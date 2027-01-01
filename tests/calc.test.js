const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../calc.js');

const base = {
  balance: 1000, salary: 3000, salaryDay: 9, cardCharge: 2000, cardDay: 10,
  savingsOrder: 500, savingsDay: 10, fixedMonthly: 0, fixedDay: 1,
  creditFrame: 1000, safetyBuffer: 200, goalTarget: 15000, goalSaved: 5000, monthlySaving: 1000
};

test('forecast applies salary before card and savings', () => {
  const r = calc.forecast(base, [], new Date(2027, 0, 1), 15);
  assert.equal(r.afterCardBalance, 1500);
  assert.equal(r.withinFrame, true);
});

test('logged expenses reduce the forecast', () => {
  const r = calc.forecast(base, [{ amount: 300 }], new Date(2027, 0, 1), 15);
  assert.equal(r.spent, 300);
  assert.equal(r.afterCardBalance, 1200);
});

test('safe daily respects frame and safety buffer', () => {
  const r = calc.forecast({ ...base, balance: 0, salary: 0, cardCharge: 500, savingsOrder: 0 }, [], new Date(2027, 0, 1), 15);
  assert.equal(r.minBalance, -500);
  assert.equal(r.headroom, 500);
  assert.equal(r.safeTotal, 300);
  assert.ok(r.safeDaily > 0);
});

test('goal progress computes remaining and months', () => {
  const g = calc.goalProgress(base);
  assert.equal(g.remaining, 10000);
  assert.equal(g.percent, 33);
  assert.equal(g.months, 10);
});

test('nextDayOfMonth rolls to next month', () => {
  const d = calc.nextDayOfMonth(new Date(2027, 0, 11), 10);
  assert.equal(d.getMonth(), 1);
  assert.equal(d.getDate(), 10);
});

test('Elad numbers: card charge counted once, salary/savings monthly, headroom after charge', () => {
  const s = { balance: 658, salary: 3105, salaryDay: 9, cardCharge: 5182, cardDay: 10,
    savingsOrder: 1350, savingsDay: 10, fixedMonthly: 0, fixedDay: 1,
    creditFrame: 3000, cardFrame: 4000, safetyBuffer: 0 };
  const r = calc.forecast(s, [], new Date(2027, 0, 1), 45);
  assert.equal(r.afterCardBalance, -2769);
  assert.equal(r.afterCardHeadroom, 231);
  assert.equal(r.minBalance, -2769);
  assert.equal(r.headroom, 231);
  assert.equal(r.events.filter(e => e.type === 'card').length, 1);
  assert.equal(r.events.filter(e => e.type === 'salary').length, 2);
  assert.equal(r.events.filter(e => e.type === 'savings').length, 2);
});
