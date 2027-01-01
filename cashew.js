(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HowMuchLeftCashew = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Cashew CSV export/import parsing. Cashew stores expenses as negative
  // amounts and income as positive. Headers may be English or Hebrew and
  // the delimiter may be comma, semicolon or tab.
  const HEADER_ALIASES = {
    date: ['date', 'תאריך', 'יום'],
    amount: ['amount', 'סכום', 'סך'],
    title: ['title', 'name', 'שם', 'כותרת', 'תיאור', 'merchant', 'payee'],
    category: ['category', 'category name', 'קטגוריה'],
    subcategory: ['subcategory', 'sub category', 'sub-category', 'תת קטגוריה', 'תת־קטגוריה'],
    note: ['note', 'notes', 'הערה', 'הערות'],
    account: ['account', 'wallet', 'חשבון', 'ארנק'],
    income: ['income', 'הכנסה'],
    type: ['type', 'סוג']
  };
  const CARD_WORDS = ['אשראי', 'ישראכרט', 'כרטיס', 'visa', 'mastercard', 'card', 'amex', 'דיינרס', 'cal', 'max'];
  const CASH_WORDS = ['מזומן', 'עו"ש', 'עוש', 'בנק', 'cash', 'bank', 'checking'];

  function splitRows(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = src.split(/\r?\n/).find(l => l.trim()) || '';
    const counts = [',', ';', '\t'].map(d => [d, firstLine.split(d).length - 1]);
    counts.sort((a, b) => b[1] - a[1]);
    const delim = counts[0][1] > 0 ? counts[0][0] : ',';
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"') {
          if (src[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && src[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(v => String(v).trim() !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.some(v => String(v).trim() !== '')) rows.push(row);
    return rows;
  }
  function parseAmount(raw) {
    if (raw == null) return NaN;
    let s = String(raw).trim().replace(/[₪$€\s]/g, '');
    if (!s) return NaN;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    if (s.endsWith('-')) { negative = true; s = s.slice(0, -1); }
    // 1,234.56 vs 1.234,56 vs 1234,56
    if (s.includes(',') && s.includes('.')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (s.includes(',')) {
      const parts = s.split(',');
      s = parts.length === 2 && parts[1].length !== 3 ? s.replace(',', '.') : s.replace(/,/g, '');
    }
    const n = parseFloat(s);
    return isNaN(n) ? NaN : (negative ? -Math.abs(n) : n);
  }
  function parseDate(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
    if (m) {
      let [, a, b, y] = m.map(Number);
      // Hebrew/Israeli exports are day-first; swap only if impossible.
      if (a <= 12 && b > 12) [a, b] = [b, a];
      return iso(y, b, a);
    }
    const d = new Date(s);
    return isNaN(d) ? null : iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  function iso(y, mo, d) {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  function mapHeaders(headerRow) {
    const normalized = headerRow.map(h => String(h || '').trim().toLowerCase());
    const map = {};
    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      const idx = normalized.findIndex(h => aliases.includes(h));
      if (idx >= 0) map[key] = idx;
    }
    return map;
  }
  function inferMethod(tx, defaultMethod) {
    const hay = `${tx.account || ''} ${tx.category || ''}`.toLowerCase();
    if (CARD_WORDS.some(w => hay.includes(w))) return 'card';
    if (CASH_WORDS.some(w => hay.includes(w))) return 'cash';
    return defaultMethod === 'cash' ? 'cash' : 'card';
  }
  function dedupeKey(tx) {
    return `${String(tx.date).slice(0, 10)}|${Math.round(Math.abs(+tx.amount) * 100)}|${String(tx.title || '').trim().toLowerCase()}`;
  }
  // Returns { transactions, skipped: {income, invalid, balanceCorrection}, headers }
  // Each transaction: { date:'YYYY-MM-DD', amount: positive, title, category,
  //                     account, note, method }
  function parseCashewCsv(text, options) {
    const opts = options || {};
    const rows = splitRows(text);
    if (!rows.length) return { transactions: [], skipped: { income: 0, invalid: 0, balanceCorrection: 0 }, error: 'empty' };
    const headers = mapHeaders(rows[0]);
    if (headers.date == null || headers.amount == null) {
      return { transactions: [], skipped: { income: 0, invalid: 0, balanceCorrection: 0 }, error: 'headers', headers: rows[0] };
    }
    const get = (row, key) => headers[key] == null ? '' : String(row[headers[key]] ?? '').trim();
    const transactions = [];
    const skipped = { income: 0, invalid: 0, balanceCorrection: 0 };
    for (const row of rows.slice(1)) {
      const date = parseDate(get(row, 'date'));
      const amount = parseAmount(get(row, 'amount'));
      const category = get(row, 'category');
      const type = get(row, 'type').toLowerCase();
      const incomeFlag = /^(1|true|yes|כן)$/i.test(get(row, 'income'));
      if (!date || isNaN(amount) || amount === 0) { skipped.invalid++; continue; }
      if (/balance correction|תיקון מאזן|תיקון יתרה/i.test(category) || type === 'balance correction') {
        skipped.balanceCorrection++; continue;
      }
      if (amount > 0 || incomeFlag || /income|הכנסה/.test(type)) { skipped.income++; continue; }
      const title = get(row, 'title') || get(row, 'note') || category || 'הוצאה';
      const tx = {
        date, amount: Math.round(Math.abs(amount) * 100) / 100, title,
        category: category || 'אחר', subcategory: get(row, 'subcategory'),
        account: get(row, 'account'), note: get(row, 'note')
      };
      tx.method = inferMethod(tx, opts.defaultMethod);
      transactions.push(tx);
    }
    transactions.sort((a, b) => a.date.localeCompare(b.date));
    return { transactions, skipped, headers: rows[0] };
  }
  // Classify parsed transactions against existing expenses and the card
  // cycle. Card purchases in the current cycle raise the expected charge;
  // older card purchases were already charged and are skipped. Recent cash
  // becomes a real expense; older cash is already reflected in the balance.
  function planImport(transactions, existingExpenses, settings, today) {
    const s = settings || {};
    const now = today ? new Date(today) : new Date();
    const cardDay = s.cardDay || 10;
    const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
    const todayStart = startOfDay(now);
    // Start of current card cycle: day after the most recent charge day.
    let cycleStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), cardDay + 1);
    if (cycleStart > todayStart) cycleStart = new Date(todayStart.getFullYear(), todayStart.getMonth() - 1, cardDay + 1);
    const seen = new Set((existingExpenses || []).map(e => dedupeKey({
      date: String(e.date || '').slice(0, 10), amount: e.amount, title: e.title
    })));
    const plan = {
      cardCurrent: [], cardPast: [], cashRecent: [], cashOld: [], duplicates: [],
      total: 0, dateFrom: null, dateTo: null
    };
    for (const tx of transactions || []) {
      plan.total += tx.amount;
      if (!plan.dateFrom || tx.date < plan.dateFrom) plan.dateFrom = tx.date;
      if (!plan.dateTo || tx.date > plan.dateTo) plan.dateTo = tx.date;
      const key = dedupeKey(tx);
      if (seen.has(key)) { plan.duplicates.push(tx); continue; }
      seen.add(key);
      const d = startOfDay(tx.date + 'T00:00:00');
      if (tx.method === 'card') {
        (d >= cycleStart ? plan.cardCurrent : plan.cardPast).push(tx);
      } else {
        (d >= cycleStart ? plan.cashRecent : plan.cashOld).push(tx);
      }
    }
    plan.total = Math.round(plan.total * 100) / 100;
    plan.cardCurrentTotal = Math.round(plan.cardCurrent.reduce((a, t) => a + t.amount, 0) * 100) / 100;
    plan.cashRecentTotal = Math.round(plan.cashRecent.reduce((a, t) => a + t.amount, 0) * 100) / 100;
    plan.cycleStart = cycleStart.toISOString().slice(0, 10);
    return plan;
  }
  return { splitRows, parseAmount, parseDate, inferMethod, dedupeKey, parseCashewCsv, planImport };
});
