const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../calc.js');

const base = {
  balance: 1000, salary: 3000, salaryDay: 9, cardCharge: 2000, cardDay: 10,
  savingsOrder: 500, savingsDay: 10, fixedMonthly: 0, fixedDay: 1,
  creditFrame: 1000, safetyBuffer: 200, goalTarget: 15000, goalSaved: 5000, monthlySaving: 1000
};
const jan1 = new Date(2027, 0, 1);
const sim = (over) => ({
  id: 's1', title: 'בדיקה', amount: 300, date: '2027-01-03',
  recurrence: 'once', method: 'cash', enabled: true, ...over
});

test('one-off cash simulation lowers after-card, headroom and safe daily', () => {
  const r = calc.simulate(base, [], [sim()], jan1, 35);
  assert.equal(r.base.afterCardBalance, 1500);
  assert.equal(r.sim.afterCardBalance, 1200);
  assert.equal(r.delta.afterCard, -300);
  assert.equal(r.delta.headroom, -300);
  assert.ok(r.delta.safeDaily < 0);
  assert.equal(r.breachesFrame, false);
});

test('card simulation before charge day hits the upcoming charge', () => {
  const r = calc.simulate(base, [], [sim({ method: 'card', date: '2027-01-05' })], jan1, 35);
  assert.equal(r.sim.simEvents.length, 1);
  assert.equal(new Date(r.sim.simEvents[0].date).getDate(), 10);
  assert.equal(r.delta.afterCard, -300);
});

test('card simulation after charge day hits next month, not the upcoming charge', () => {
  const r = calc.simulate(base, [], [sim({ method: 'card', date: '2027-01-11' })], jan1, 45);
  assert.equal(r.sim.simEvents.length, 1);
  assert.equal(new Date(r.sim.simEvents[0].date).getMonth(), 1); // February
  assert.equal(r.delta.afterCard, 0); // January charge unchanged
  const last = r.sim.points.length - 1;
  assert.equal(r.sim.points[last].balance, r.base.points[last].balance - 300); // February charge drops
});

test('monthly recurring simulation repeats within the horizon', () => {
  const r = calc.simulate(base, [], [sim({ recurrence: 'monthly', date: '2027-01-05', amount: 100 })], jan1, 40);
  assert.equal(r.sim.simEvents.length, 2); // Jan 5 + Feb 5
  assert.equal(r.sim.simEvents.reduce((sum, e) => sum + e.amount, 0), -200);
  assert.equal(r.delta.minBalance, -100); // low point is before the February repeat
});

test('disabled simulation items are ignored', () => {
  const r = calc.simulate(base, [], [sim({ enabled: false, amount: 9999 })], jan1, 35);
  assert.equal(r.activeCount, 0);
  assert.equal(r.delta.afterCard, 0);
  assert.equal(r.sim.minBalance, r.base.minBalance);
});

test('multiple simulations stack and frame breach is flagged', () => {
  const items = [sim({ id: 'a', amount: 2000 }), sim({ id: 'b', amount: 1000, date: '2027-01-04' })];
  const r = calc.simulate(base, [], items, jan1, 35);
  assert.equal(r.activeCount, 2);
  assert.equal(r.delta.afterCard, -3000);
  assert.equal(r.breachesFrame, true);
  assert.equal(r.newBreach, true); // base was within frame, simulation is not
});

test('past one-off cash simulation is treated as owed today', () => {
  const r = calc.simulate(base, [], [sim({ date: '2026-12-20' })], jan1, 35);
  assert.equal(r.sim.simEvents.length, 1);
  assert.equal(r.delta.afterCard, -300);
});

test('simulate does not mutate its inputs', () => {
  const settings = { ...base };
  const expenses = [{ amount: 50 }];
  const items = [sim()];
  const snapshot = JSON.stringify({ settings, expenses, items });
  calc.simulate(settings, expenses, items, jan1, 35);
  assert.equal(JSON.stringify({ settings, expenses, items }), snapshot);
});

test('card installments split across consecutive monthly charges', () => {
  const r = calc.simulate(base, [], [sim({ method: 'card', date: '2027-01-05', amount: 900, installments: 3 })], jan1, 75);
  assert.equal(r.sim.simEvents.length, 3);
  assert.deepEqual(r.sim.simEvents.map(e => e.amount), [-300, -300, -300]);
  assert.deepEqual(r.sim.simEvents.map(e => new Date(e.date).getMonth()), [0, 1, 2]); // Jan/Feb/Mar charges
  assert.deepEqual(r.sim.simEvents.map(e => e.installment), [1, 2, 3]);
  assert.equal(r.delta.afterCard, -300); // only first installment in January charge
});

test('installments after charge day start next month; remainder in last payment', () => {
  const r = calc.simulate(base, [], [sim({ method: 'card', date: '2027-01-11', amount: 100, installments: 3 })], jan1, 120);
  assert.deepEqual(r.sim.simEvents.map(e => e.amount), [-33.33, -33.33, -33.34]);
  assert.equal(new Date(r.sim.simEvents[0].date).getMonth(), 1); // February
  assert.equal(r.delta.afterCard, 0);
});

test('installments are clamped to 12 and ignored for cash', () => {
  const many = calc.simulationEvents(base, [sim({ method: 'card', amount: 1200, installments: 99 })], jan1, 400);
  assert.equal(many.length, 12);
  const cash = calc.simulationEvents(base, [sim({ method: 'cash', amount: 600, installments: 6 })], jan1, 35);
  assert.equal(cash.length, 1);
  assert.equal(cash[0].amount, -600);
});

test('postponing by a month moves the charge to the next cycle', () => {
  const item = sim({ method: 'card', date: '2027-01-05', amount: 300 });
  const before = calc.simulate(base, [], [item], jan1, 45);
  const postponed = { ...item, date: calc.addMonths(new Date(2027, 0, 5), 1).toISOString().slice(0, 10) };
  const after = calc.simulate(base, [], [postponed], jan1, 45);
  assert.equal(before.delta.afterCard, -300);
  assert.equal(after.delta.afterCard, 0); // January charge freed
  assert.equal(calc.addMonths(new Date(2027, 0, 31), 1).getDate(), 28); // month-end clamp
});

test('verdict follows headroom after simulation', () => {
  assert.equal(calc.simulate(base, [], [], jan1, 35).verdict, null);
  assert.equal(calc.simulate(base, [], [sim({ amount: 100 })], jan1, 35).verdict.level, 'yes');
  // base headroom 2000 (min 1000 + frame 1000); buffer 200
  assert.equal(calc.simulate(base, [], [sim({ amount: 1900 })], jan1, 35).verdict.level, 'tight');
  const no = calc.simulate(base, [], [sim({ amount: 2500 })], jan1, 35);
  assert.equal(no.verdict.level, 'no');
  assert.equal(no.verdict.label, 'לא עכשיו');
});

test('goal impact: delay in months from total simulated spend', () => {
  const r = calc.simulate(base, [], [sim({ amount: 2000 })], jan1, 35);
  assert.equal(r.goalImpact.total, 2000);
  assert.equal(r.goalImpact.delayMonths, 2); // 2000 / 1000 monthly
  assert.equal(r.goalImpact.monthsBefore, 10); // (15000-5000)/1000
  assert.equal(r.goalImpact.monthsAfter, 12);
  const monthly = calc.goalImpact(base, [sim({ amount: 100, recurrence: 'monthly' })]);
  assert.equal(monthly.total, 1200); // a year of recurring
  assert.equal(calc.goalImpact({ ...base, monthlySaving: 0 }, [sim()]).delayMonths, null);
  assert.equal(calc.goalImpact(base, [sim({ enabled: false })]).total, 0);
});
