const test = require('node:test');
const assert = require('node:assert');
const calc = require('../calc.js');

const settings = {
  balance: 658, salary: 3105, salaryDay: 9, cardCharge: 5182, cardDay: 10,
  savingsOrder: 1350, savingsDay: 10, fixedMonthly: 0, fixedDay: 1,
  creditFrame: 3000, cardFrame: 4000, safetyBuffer: 300,
  goalTarget: 15000, goalSaved: 0, monthlySaving: 500
};

test('card expense does not hit balance twice', () => {
  const base = calc.forecast(settings, [], new Date(2027, 0, 1), 35);
  const withCard = calc.forecast(
    { ...settings, cardCharge: settings.cardCharge + 100 },
    [{ amount: 100, method: 'card', date: new Date(2027, 0, 1).toISOString() }],
    new Date(2027, 0, 1), 35);
  assert.equal(withCard.spent, 0);
  assert.equal(withCard.cardSpent, 100);
  assert.equal(withCard.afterCardBalance, base.afterCardBalance - 100);
});

test('weekly summary counts card and cash in last 7 days', () => {
  const today = new Date(2027, 0, 7);
  const expenses = [
    { amount: 100, method: 'card', date: new Date(2027, 0, 7).toISOString() },
    { amount: 50, method: 'cash', date: new Date(2027, 0, 3).toISOString() },
    { amount: 999, method: 'cash', date: new Date(2026, 11, 20).toISOString() }
  ];
  const w = calc.weeklySummary(settings, expenses, today);
  assert.equal(w.days.length, 7);
  assert.equal(w.spent, 150);
  assert.equal(w.weeklyBudget, w.dailyBudget * 7);
  assert.equal(w.remaining, w.weeklyBudget - 150);
});

test('reminders fire on salary day, day before charge, charge day only', () => {
  const fc = calc.forecast(settings, [], new Date(2027, 0, 9), 35);
  assert.equal(calc.reminderFor(settings, fc, new Date(2027, 0, 9)).type, 'charge-tomorrow');
  assert.equal(calc.reminderFor(settings, fc, new Date(2027, 0, 10)).type, 'charge-today');
  assert.equal(calc.reminderFor({ ...settings, cardDay: 20 }, fc, new Date(2027, 0, 9)).type, 'salary-today');
  assert.equal(calc.reminderFor(settings, fc, new Date(2027, 0, 5)), null);
  assert.match(calc.reminderFor(settings, fc, new Date(2027, 0, 10)).body, /מרווח/);
});
