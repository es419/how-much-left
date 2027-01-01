'use strict';
const KEY = 'how-much-left-v1';
const defaults = {
  settings: {
    balance: 1000, salary: 3200, salaryDay: 9, cardCharge: 1800, cardDay: 10,
    savingsOrder: 800, savingsDay: 10, fixedMonthly: 300, fixedDay: 1,
    creditFrame: 3000, safetyBuffer: 300, goalTarget: 15000, goalSaved: 4000, monthlySaving: 800
  },
  expenses: [], theme: 'light'
};
let state = load();
function load() {
  try { return { ...structuredClone(defaults), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return structuredClone(defaults); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
const fmt = n => '₪' + Math.round(n).toLocaleString('he-IL');
const dateFmt = d => new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });

const fields = [
  ['balance','יתרה נוכחית ₪'],['salary','שכר צפוי ₪'],['salaryDay','יום שכר'],
  ['cardCharge','חיוב כרטיס צפוי ₪'],['cardDay','יום חיוב'],
  ['savingsOrder','הוראת חיסכון ₪'],['savingsDay','יום חיסכון'],
  ['fixedMonthly','הוצאות קבועות חודשיות ₪'],['fixedDay','יום קבועות'],
  ['creditFrame','מסגרת אשראי ₪'],['safetyBuffer','מרווח ביטחון ₪'],
  ['goalTarget','יעד מעבר דירה ₪'],['goalSaved','נחסך עד כה ₪'],['monthlySaving','חיסכון חודשי ₪']
];

function renderSettings() {
  const form = document.getElementById('settingsForm');
  form.innerHTML = fields.map(([k, label]) =>
    `<label class="field"><span>${label}</span><input name="${k}" type="number" inputmode="decimal" value="${state.settings[k]}"></label>`
  ).join('') + '<button class="primary" type="submit">שמור הגדרות</button>';
}
function renderChart(points) {
  const svg = document.getElementById('chart');
  const vals = points.map(p => p.balance);
  const min = Math.min(0, ...vals), max = Math.max(0, ...vals), range = Math.max(1, max - min);
  const x = i => 8 + i * (324 / (points.length - 1));
  const y = v => 128 - ((v - min) / range) * 116;
  const line = points.map((p, i) => `${x(i)},${y(p.balance)}`).join(' ');
  svg.innerHTML = `
    <line x1="8" x2="332" y1="${y(0)}" y2="${y(0)}" stroke="var(--border)" stroke-width="1"/>
    <polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
}
function render() {
  document.documentElement.dataset.theme = state.theme;
  const r = HowMuchLeftCalc.forecast(state.settings, state.expenses, new Date(), 35);
  const g = HowMuchLeftCalc.goalProgress(state.settings);
  document.getElementById('safeDaily').textContent = fmt(r.safeDaily);
  document.getElementById('safeNote').textContent = r.withinFrame
    ? `אפשר להוציא עד ${fmt(r.safeTotal)} עד החיוב ב־${dateFmt(r.cardDate)} ועדיין להישאר במסגרת.`
    : 'שימו לב: התחזית חורגת מהמסגרת. כדאי לעצור הוצאות או להעביר כרית ביטחון.';
  document.getElementById('afterCard').textContent = fmt(r.afterCardBalance);
  document.getElementById('headroom').textContent = fmt(r.headroom);
  document.getElementById('daysToCard').textContent = r.daysToCard;
  document.getElementById('minNote').textContent = `נקודה נמוכה בתחזית: ${fmt(r.minBalance)} ב־${dateFmt(r.minDate)}`;
  renderChart(r.points);
  document.getElementById('events').innerHTML = r.events.slice(0, 6).map(e =>
    `<li><span>${e.label} · ${dateFmt(e.date)}</span><b>${e.amount > 0 ? '+' : ''}${fmt(e.amount)}</b></li>`).join('') || '<li>אין אירועים</li>';
  document.getElementById('spentTotal').textContent = fmt(r.spent);
  document.getElementById('expenseList').innerHTML = state.expenses.slice().reverse().map(e =>
    `<li><span>${e.title} · ${e.category} · ${dateFmt(e.date)}</span><span><b>${fmt(e.amount)}</b> <button class="del" data-del="${e.id}" aria-label="מחק">×</button></span></li>`
  ).join('') || '<li>עדיין אין הוצאות</li>';
  document.getElementById('goalPercent').textContent = g.percent + '%';
  document.getElementById('goalBar').style.width = g.percent + '%';
  document.getElementById('goalNote').textContent = g.remaining === 0
    ? 'הגעת ליעד. אפשר להתחיל לחפש דירה.'
    : `נשארו ${fmt(g.remaining)} מתוך ${fmt(g.target)}.` + (g.months ? ` בקצב הנוכחי: כ־${g.months} חודשים.` : ' הגדר חיסכון חודשי כדי לראות זמן הגעה.');
  renderSettings();
}

document.querySelectorAll('.pill button').forEach((btn, i) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pill button').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + btn.dataset.view));
    document.querySelector('.pill-indicator').style.transform = `translateX(${i * -100}%)`;
  });
});
document.getElementById('expenseForm').addEventListener('submit', e => {
  e.preventDefault();
  state.expenses.push({
    id: Date.now(), amount: +document.getElementById('expAmount').value,
    title: document.getElementById('expTitle').value.trim(),
    category: document.getElementById('expCategory').value, date: new Date().toISOString()
  });
  e.target.reset(); save(); render();
});
document.getElementById('expenseList').addEventListener('click', e => {
  const id = e.target.dataset.del;
  if (!id) return;
  state.expenses = state.expenses.filter(x => x.id !== +id); save(); render();
});
document.getElementById('settingsForm').addEventListener('submit', e => {
  e.preventDefault();
  for (const [k] of fields) state.settings[k] = +e.target.elements[k].value || 0;
  save(); render();
});
document.getElementById('themeBtn').addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark'; save(); render();
});
document.getElementById('exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'how-much-left-backup.json'; a.click();
  URL.revokeObjectURL(a.href);
});
document.getElementById('importFile').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  state = { ...structuredClone(defaults), ...JSON.parse(await file.text()) };
  save(); render();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
