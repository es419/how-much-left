const test = require('node:test');
const assert = require('node:assert/strict');
const cashew = require('../cashew.js');

test('parses Cashew English CSV: negative is expense, positive is income', () => {
  const csv = [
    'date,amount,title,category,account,note',
    '2027-01-01 13:20,-85.50,סופר,אוכל,ישראכרט,',
    '2027-01-01,3105,משכורת,הכנסה,בנק,',
    '2026-12-30,-40,אוטובוס,תחבורה,מזומן,'
  ].join('\n');
  const r = cashew.parseCashewCsv(csv);
  assert.equal(r.transactions.length, 2);
  assert.equal(r.skipped.income, 1);
  assert.equal(r.transactions[1].amount, 85.5);
  assert.equal(r.transactions[1].method, 'card');
  assert.equal(r.transactions[0].method, 'cash');
});

test('supports Hebrew headers, semicolons and quoted commas', () => {
  const csv = 'תאריך;סכום;שם;קטגוריה;חשבון\n01/01/2027;-1,234.56;"חנות, גדולה";קניות;כרטיס אשראי';
  const r = cashew.parseCashewCsv(csv);
  assert.equal(r.transactions.length, 1);
  assert.equal(r.transactions[0].date, '2027-01-01');
  assert.equal(r.transactions[0].amount, 1234.56);
  assert.equal(r.transactions[0].title, 'חנות, גדולה');
  assert.equal(r.transactions[0].method, 'card');
});

test('skips balance corrections and invalid rows', () => {
  const csv = [
    'date,amount,title,category',
    '2027-01-01,-5034,תיקון,Balance Correction',
    'not-a-date,-10,שבור,אחר',
    '2027-01-02,0,אפס,אחר',
    '2027-01-02,-25,קפה,אוכל'
  ].join('\n');
  const r = cashew.parseCashewCsv(csv, { defaultMethod: 'cash' });
  assert.equal(r.transactions.length, 1);
  assert.equal(r.transactions[0].method, 'cash');
  assert.equal(r.skipped.balanceCorrection, 1);
  assert.equal(r.skipped.invalid, 2);
});

test('amount and date variants', () => {
  assert.equal(cashew.parseAmount('₪1,234.56'), 1234.56);
  assert.equal(cashew.parseAmount('-85,50'), -85.5);
  assert.equal(cashew.parseAmount('(40)'), -40);
  assert.equal(cashew.parseDate('31/12/2026'), '2026-12-31');
  assert.equal(cashew.parseDate('2027-02-30'), null);
});

test('planImport dedupes against manual expenses and within file', () => {
  const txs = [
    { date: '2027-01-01', amount: 85.5, title: 'סופר', method: 'card' },
    { date: '2027-01-01', amount: 85.5, title: 'סופר', method: 'card' },
    { date: '2027-01-02', amount: 40, title: 'אוטובוס', method: 'cash' },
    { date: '2026-11-15', amount: 900, title: 'ישן בכרטיס', method: 'card' },
    { date: '2026-11-16', amount: 60, title: 'ישן במזומן', method: 'cash' }
  ];
  const existing = [{ date: '2027-01-02T10:00:00.000Z', amount: 40, title: 'אוטובוס' }];
  const plan = cashew.planImport(txs, existing, { cardDay: 10 }, new Date(2027, 0, 5));
  assert.equal(plan.cardCurrent.length, 1);
  assert.equal(plan.cardCurrentTotal, 85.5);
  assert.equal(plan.duplicates.length, 2);
  assert.equal(plan.cardPast.length, 1);
  assert.equal(plan.cashOld.length, 1);
  assert.equal(plan.cashRecent.length, 0);
  assert.equal(plan.dateFrom, '2026-11-15');
  assert.equal(plan.dateTo, '2027-01-02');
});
