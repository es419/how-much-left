'use strict';
const KEY = 'how-much-left-v1';
const defaults = {
  settings: {
    balance: 1000, salary: 3200, salaryDay: 9, cardCharge: 1800, cardDay: 10,
    savingsOrder: 800, savingsDay: 10, fixedMonthly: 300, fixedDay: 1,
    creditFrame: 3000, cardFrame: 4000, safetyBuffer: 300, badgeEnabled: 1, remindersEnabled: 1, goalTarget: 15000, goalSaved: 4000, monthlySaving: 800
  },
  expenses: [], theme: 'light'
};
let state = load();
function load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...structuredClone(defaults), ...parsed,
      settings: { ...structuredClone(defaults.settings), ...(parsed.settings || {}) } };
  }
  catch { return structuredClone(defaults); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

// Simulator items live under their own key and never touch real data
// until the user explicitly converts one into a real expense.
const SIM_KEY = 'how-much-left-sim-v1';
let sims = loadSims();
let editingSimId = null;
function loadSims() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SIM_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function saveSims() { localStorage.setItem(SIM_KEY, JSON.stringify(sims)); }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => '₪' + Math.round(n).toLocaleString('he-IL');
const dateFmt = d => new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });

const fields = [
  ['balance','יתרה נוכחית ₪'],['salary','שכר צפוי ₪'],['salaryDay','יום שכר'],
  ['cardCharge','חיוב כרטיס צפוי ₪'],['cardDay','יום חיוב'],
  ['savingsOrder','הוראת חיסכון ₪'],['savingsDay','יום חיסכון'],
  ['fixedMonthly','הוצאות קבועות חודשיות ₪'],['fixedDay','יום קבועות'],
  ['creditFrame','מסגרת עו״ש (מינוס) ₪'],['cardFrame','מסגרת כרטיס ₪'],['safetyBuffer','מרווח ביטחון ₪'],
  ['goalTarget','יעד מעבר דירה ₪'],['goalSaved','נחסך עד כה ₪'],['monthlySaving','חיסכון חודשי ₪']
];

function updateBadge(r) {
  const toggle = document.getElementById('badgeToggle');
  if (toggle) toggle.checked = !!state.settings.badgeEnabled;
  if (!('setAppBadge' in navigator)) return;
  try {
    if (!state.settings.badgeEnabled) { navigator.clearAppBadge && navigator.clearAppBadge(); return; }
    const warning = r.afterCardHeadroom < (+state.settings.safetyBuffer || 0);
    navigator.setAppBadge(warning ? 1 : Math.max(0, r.daysToCard - 1));
  } catch { /* Badging API unavailable */ }
}
function renderSettings() {
  const form = document.getElementById('settingsForm');
  form.innerHTML = fields.map(([k, label]) =>
    `<label class="field"><span>${label}</span><input name="${k}" type="number" inputmode="decimal" value="${state.settings[k]}"></label>`
  ).join('') + '<button class="primary" type="submit">שמור הגדרות</button>';
}
function renderChart(points, svgId, overlayPoints, frameLimit) {
  const svg = document.getElementById(svgId || 'chart');
  const vals = points.map(p => p.balance)
    .concat(overlayPoints ? overlayPoints.map(p => p.balance) : [])
    .concat(frameLimit != null ? [frameLimit] : []);
  const min = Math.min(0, ...vals), max = Math.max(0, ...vals), range = Math.max(1, max - min);
  const x = i => 8 + i * (324 / (points.length - 1));
  const y = v => 128 - ((v - min) / range) * 116;
  const line = pts => pts.map((p, i) => `${x(i)},${y(p.balance)}`).join(' ');
  svg.innerHTML = `
    <line x1="8" x2="332" y1="${y(0)}" y2="${y(0)}" stroke="var(--border)" stroke-width="1"/>
    ${frameLimit != null ? `<line x1="8" x2="332" y1="${y(frameLimit)}" y2="${y(frameLimit)}" stroke="var(--error)" stroke-width="1.5" stroke-dasharray="5 4"/>` : ''}
    ${overlayPoints ? `<polyline points="${line(overlayPoints)}" fill="none" stroke="var(--muted)" stroke-width="2.5" stroke-dasharray="6 4" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
    <polyline points="${line(points)}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
}
function cyclesHtml(cycles, title) {
  if (!cycles || !cycles.length) return '';
  const rows = cycles.map(c => {
    const label = c.index === 0 ? `מחזור נוכחי · חיוב ${dateFmt(c.chargeDate)}`
      : c.index === 1 ? `מחזור הבא · חיוב ${dateFmt(c.chargeDate)} (מתחיל מאפס אחרי ה־${state.settings.cardDay || 10})`
      : `חיוב ${dateFmt(c.chargeDate)}`;
    const pct = c.utilization == null ? '' : ` · ${c.utilization}% מהמסגרת`;
    const detail = c.frame > 0
      ? `${fmt(c.total)} מתוך ${fmt(c.frame)}${pct} · ${c.overFrame ? `חריגה של ${fmt(-c.remaining)}` : `נשאר ${fmt(c.remaining)}`}`
      : fmt(c.total);
    const simNote = c.simAmount > 0 ? ` <span class="muted">(כולל ${fmt(c.simAmount)} מהסימולציה)</span>` : '';
    const width = c.utilization == null ? 0 : Math.min(100, Math.max(0, c.utilization));
    return `<div class="cycle${c.overFrame ? ' over' : ''}">
      <div class="cycle-head"><span>${label}</span><b>${detail}</b></div>
      <div class="cycle-bar"><i style="width:${width}%"></i></div>${simNote}
    </div>`;
  }).join('');
  return `<div class="cycles"><h3>${title}</h3>${rows}</div>`;
}
function renderSimulator() {
  const result = HowMuchLeftCalc.simulate(state.settings, state.expenses, sims, new Date(), 45);
  const { base, sim, delta } = result;
  const deltaCell = v => v === 0 ? '<span class="muted">ללא שינוי</span>'
    : `<b class="${v < 0 ? 'neg' : 'pos'}">${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}</b>`;
  const row = (label, before, after, d) =>
    `<tr><td>${label}</td><td>${fmt(before)}</td><td><b>${fmt(after)}</b></td><td>${deltaCell(d)}</td></tr>`;
  // Hero: the one number that matters — what is left after the next charge.
  const cardDayNum = +state.settings.cardDay || 10;
  const monthName = new Date(base.cardDate).toLocaleDateString('he-IL', { month: 'long' });
  const hasSim = result.activeCount > 0;
  const heroDelta = delta.afterCard === 0
    ? 'בלי שינוי מהמצב הנוכחי'
    : `הפרש ${delta.afterCard > 0 ? '+' : '−'}${fmt(Math.abs(delta.afterCard))}`;
  document.getElementById('simHero').innerHTML = `
    <span class="sim-hero-label">אחרי ה־${cardDayNum} ב${monthName} ${hasSim ? 'יישאר לך עם הסימולציה' : 'יישאר לך'}</span>
    <strong class="sim-hero-num${sim.afterCardBalance < 0 ? ' neg' : ''}">${fmt(sim.afterCardBalance)}</strong>
    <span class="sim-hero-sub">${hasSim
      ? `בלי הסימולציה: <b>${fmt(base.afterCardBalance)}</b> · ${heroDelta}`
      : 'הוסף הוצאה למעלה כדי לראות איך היא משנה את המספר הזה'}</span>`;
  // Headroom gauge: where the after-charge balance sits between the
  // overdraft ceiling (-frame) and a comfortable positive balance.
  const frame = Math.max(0, +state.settings.creditFrame || 0);
  const gaugeMax = Math.max(1000, base.afterCardBalance, sim.afterCardBalance);
  const gaugeMin = -frame;
  const pos = v => Math.min(100, Math.max(0, ((v - gaugeMin) / Math.max(1, gaugeMax - gaugeMin)) * 100));
  const headroomAfter = sim.afterCardHeadroom;
  const gaugeLevel = headroomAfter < 0 ? 'no'
    : headroomAfter < (+state.settings.safetyBuffer || 0) ? 'tight' : 'yes';
  document.getElementById('simHeadroomBar').innerHTML = `
    <div class="sim-gauge ${gaugeLevel}">
      <div class="sim-gauge-head">
        <span>מרווח מהמסגרת אחרי החיוב</span>
        <b class="${headroomAfter < 0 ? 'neg' : ''}">${headroomAfter < 0 ? `חריגה של ${fmt(-headroomAfter)}` : fmt(headroomAfter)}</b>
      </div>
      <div class="sim-gauge-track" role="img" aria-label="מרווח מהמסגרת ${fmt(headroomAfter)}">
        <i class="sim-gauge-fill" style="width:${pos(sim.afterCardBalance)}%"></i>
        <i class="sim-gauge-zero" style="inset-inline-start:${pos(0)}%"></i>
        ${hasSim && delta.afterCard !== 0 ? `<i class="sim-gauge-base" style="inset-inline-start:${pos(base.afterCardBalance)}%" title="בלי סימולציה"></i>` : ''}
        <i class="sim-gauge-marker" style="inset-inline-start:${pos(sim.afterCardBalance)}%"></i>
      </div>
      <div class="sim-gauge-labels">
        <span>תקרה ${fmt(-frame)}</span>
        <span>אפס</span>
        <span>${hasSim && delta.afterCard !== 0 ? 'הקו האפור: בלי סימולציה' : ''}</span>
      </div>
    </div>`;
  document.getElementById('simCompare').innerHTML =
    '<tr><th></th><th>עכשיו</th><th>עם סימולציה</th><th>הפרש</th></tr>' +
    row('מרווח מהמסגרת אחרי החיוב הקרוב', base.afterCardHeadroom, sim.afterCardHeadroom, delta.afterCardHeadroom) +
    row('מרווח מהמסגרת בנקודה הנמוכה (45 יום)', base.headroom, sim.headroom, delta.headroom) +
    row('בטוח להוציא היום', base.safeDaily, sim.safeDaily, delta.safeDaily) +
    row('נקודה נמוכה בתחזית', base.minBalance, sim.minBalance, delta.minBalance);
  const verdictEl = document.getElementById('simVerdict');
  if (result.verdict) {
    verdictEl.hidden = false;
    verdictEl.className = 'sim-verdict ' + result.verdict.level;
    verdictEl.textContent = result.verdict.level === 'yes'
      ? `✓ ${result.verdict.label} — נשאר מרווח של ${fmt(result.verdict.headroom)} מהמסגרת`
      : result.verdict.level === 'tight'
        ? `⚠️ ${result.verdict.label} — המרווח מהמסגרת יורד ל־${fmt(result.verdict.headroom)}, מתחת למרווח הביטחון`
        : `✕ ${result.verdict.label} — חריגה של ${fmt(-result.verdict.headroom)} מהמסגרת`;
  } else verdictEl.hidden = true;
  const gi = result.goalImpact;
  const goalEl = document.getElementById('simGoalImpact');
  if (gi && gi.total > 0) {
    goalEl.hidden = false;
    goalEl.textContent = gi.delayMonths == null
      ? `🏠 השפעה על יעד הדירה: ${fmt(gi.total)} פחות לחיסכון (הגדר חיסכון חודשי כדי לראות כמה חודשים זה דוחה).`
      : gi.delayMonths < 0.1
        ? '🏠 השפעה על יעד הדירה: זניחה, פחות מחודש דחייה.'
        : `🏠 השפעה על יעד הדירה: דוחה את היעד בכ־${gi.delayMonths} חודשים` +
          (gi.monthsBefore != null && gi.monthsAfter != null
            ? ` (מ־${gi.monthsBefore} ל־${gi.monthsAfter} חודשים בקצב הנוכחי).` : '.');
  } else goalEl.hidden = true;
  const warning = document.getElementById('simWarning');
  if (result.activeCount === 0) {
    warning.hidden = true;
  } else if (result.breachesFrame) {
    warning.hidden = false;
    warning.className = 'sim-warning danger';
    warning.textContent = result.newBreach
      ? `⚠️ שימו לב: עם הסימולציה הזאת התחזית חורגת מהמסגרת. הנקודה הנמוכה ${fmt(sim.minBalance)} ב־${dateFmt(sim.minDate)}, מתחת לגבול ${fmt(-state.settings.creditFrame)}.`
      : `⚠️ התחזית חורגת מהמסגרת גם בלי הסימולציה, והסימולציה מעמיקה את החריגה ל־${fmt(sim.minBalance)} ב־${dateFmt(sim.minDate)}.`;
  } else {
    warning.hidden = true;
  }
  renderChart(sim.points, 'simChart', base.points, -(+state.settings.creditFrame || 0));
  document.getElementById('simCardCycles').innerHTML =
    cyclesHtml(sim.cardCycles, 'ניצול מסגרת כרטיס לפי מחזור') +
    `<p class="muted">המסגרת מתאפסת אחרי החיוב ב־${state.settings.cardDay || 10} לחודש: קנייה בכרטיס אחרי ה־${state.settings.cardDay || 10} נכנסת למחזור הבא ולא מעמיסה על הנוכחי. בתשלומים, כל תשלום מופיע במחזור שלו.</p>`;
  document.getElementById('simNote').textContent = result.activeCount === 0
    ? 'עדיין אין הוצאות פעילות בסימולציה — הוסף אחת למעלה ותראה מיד את ההשפעה על 45 הימים הקרובים.'
    : `תחזית 45 ימים עם ${result.activeCount} הוצאות פעילות בסימולציה. הנתונים האמיתיים לא השתנו.`;
  document.getElementById('simList').innerHTML = sims.map(item => `
    <li class="sim-item${item.enabled === false ? ' off' : ''}">
      <input class="sim-toggle" type="checkbox" data-sim-toggle="${esc(item.id)}" ${item.enabled === false ? '' : 'checked'} aria-label="הפעל או כבה סימולציה">
      <span class="sim-main">
        <span>${esc(item.title || 'הוצאה')} · <b>${fmt(item.amount)}</b></span>
        <span class="sim-meta">${dateFmt(item.date)} · ${item.recurrence === 'monthly' ? 'חודשית חוזרת' : 'חד־פעמית'} · ${item.method === 'card' ? 'כרטיס אשראי' : 'מזומן / עו״ש'}${item.method === 'card' && +item.installments > 1 ? ` · ב־${item.installments} תשלומים של ${fmt(item.amount / item.installments)}` : ''}${item.enabled === false ? ' · כבויה' : ''}</span>
        <span class="sim-actions">
          <button class="small-btn" data-sim-act="edit" data-sim-id="${esc(item.id)}">ערוך</button>
          <button class="small-btn" data-sim-act="postpone" data-sim-id="${esc(item.id)}">דחה בחודש ⏭</button>
          <button class="small-btn make-real" data-sim-act="real" data-sim-id="${esc(item.id)}">הפוך לאמיתית</button>
          <button class="small-btn danger" data-sim-act="del" data-sim-id="${esc(item.id)}">מחק</button>
        </span>
      </span>
    </li>`).join('') || '<li>עדיין אין הוצאות בסימולציה</li>';
  document.getElementById('simClear').disabled = sims.length === 0;
}
let quickMethod = 'card';
function renderWeekly() {
  const w = HowMuchLeftCalc.weeklySummary(state.settings, state.expenses, new Date());
  const maxDay = Math.max(w.dailyBudget, ...w.days.map(d => d.spent), 1);
  const bars = w.days.map(d => {
    const label = new Date(d.date).toLocaleDateString('he-IL', { weekday: 'short' });
    const h = Math.max(3, Math.round(d.spent / maxDay * 64));
    return `<div class="week-day${d.spent > w.dailyBudget && w.dailyBudget > 0 ? ' over' : ''}"><span class="week-amt">${d.spent ? fmt(d.spent) : ''}</span><i style="height:${h}px"></i><span>${label}</span></div>`;
  }).join('');
  document.getElementById('weeklySummary').innerHTML = `
    <div class="week-hero"><strong class="${w.overBudget ? 'neg' : ''}">${fmt(w.spent)}</strong>
      <span>הוצאת ב־7 הימים האחרונים · תקציב שבועי בטוח ${fmt(w.weeklyBudget)} (${fmt(w.dailyBudget)} ליום)</span></div>
    <div class="progress"><i style="width:${Math.min(100, w.percent || 0)}%" class="${w.overBudget ? 'over' : ''}"></i></div>
    <p class="${w.overBudget ? 'neg' : 'muted'}">${w.weeklyBudget <= 0
      ? 'התקציב היומי הבטוח הוא 0 כרגע — כל הוצאה השבוע מעמיסה על המסגרת.'
      : w.overBudget
        ? `חרגת ב־${fmt(-w.remaining)} מהתקציב השבועי הבטוח (${w.percent}%). ממוצע יומי ${fmt(w.avgDaily)}.`
        : `נשארו ${fmt(w.remaining)} מהתקציב השבועי הבטוח (${w.percent ?? 0}% נוצל). ממוצע יומי ${fmt(w.avgDaily)}.`}</p>
    <div class="week-bars">${bars}</div>`;
}
let reminderDismissedFor = null;
function renderReminder(r) {
  const card = document.getElementById('reminderCard');
  const toggle = document.getElementById('reminderToggle');
  if (toggle) toggle.checked = !!state.settings.remindersEnabled;
  if (!state.settings.remindersEnabled) { card.hidden = true; return; }
  const rem = HowMuchLeftCalc.reminderFor(state.settings, r, new Date());
  const todayKey = new Date().toISOString().slice(0, 10);
  if (!rem || reminderDismissedFor === todayKey + rem.type) { card.hidden = true; return; }
  card.hidden = false;
  document.getElementById('reminderTitle').textContent = '🔔 ' + rem.title;
  document.getElementById('reminderBody').textContent = rem.body;
  const btn = document.getElementById('reminderNotifyBtn');
  btn.hidden = !('Notification' in window) || Notification.permission === 'granted';
  btn.textContent = ('Notification' in window) && Notification.permission === 'denied'
    ? 'ההתראות חסומות בהגדרות המכשיר' : 'אפשר התראות במכשיר';
  btn.disabled = ('Notification' in window) && Notification.permission === 'denied';
  try {
    const key = 'how-much-left-reminded-' + todayKey + '-' + rem.type;
    if ('Notification' in window && Notification.permission === 'granted' && !localStorage.getItem(key)) {
      new Notification(rem.title, { body: rem.body, icon: 'icon-192.png' });
      localStorage.setItem(key, '1');
    }
  } catch { /* notifications unavailable */ }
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
  document.getElementById('headroom').textContent = fmt(r.afterCardHeadroom);
  document.getElementById('daysToCard').textContent = r.daysToCard;
  updateBadge(r);
  document.getElementById('minNote').textContent = `נקודה נמוכה בתחזית: ${fmt(r.minBalance)} ב־${dateFmt(r.minDate)} · מרווח מהמסגרת שם: ${fmt(r.headroom)}. החיוב הצפוי נספר פעם אחת בלבד; שכר והוראת חיסכון חוזרים חודשית.`;
  document.getElementById('cardCycleHome').innerHTML =
    cyclesHtml(r.cardCycles, 'ניצול מסגרת כרטיס לפי מחזור');
  renderChart(r.points);
  document.getElementById('events').innerHTML = r.events.slice(0, 6).map(e =>
    `<li><span>${e.label} · ${dateFmt(e.date)}</span><b>${e.amount > 0 ? '+' : ''}${fmt(e.amount)}</b></li>`).join('') || '<li>אין אירועים</li>';
  document.getElementById('spentTotal').textContent = fmt(r.spent);
  document.getElementById('expenseList').innerHTML = state.expenses.slice().reverse().map(e =>
    `<li><span>${esc(e.title)} · ${esc(e.category)}${e.method === 'card' ? ' · כרטיס' : e.method === 'cash' ? ' · מזומן/עו״ש' : ''} · ${dateFmt(e.date)}</span><span><b>${fmt(e.amount)}</b> <button class="del" data-del="${e.id}" aria-label="מחק">×</button></span></li>`
  ).join('') || '<li>עדיין אין הוצאות</li>';
  renderSimulator();
  document.getElementById('goalPercent').textContent = g.percent + '%';
  document.getElementById('goalBar').style.width = g.percent + '%';
  document.getElementById('goalNote').textContent = g.remaining === 0
    ? 'הגעת ליעד. אפשר להתחיל לחפש דירה.'
    : `נשארו ${fmt(g.remaining)} מתוך ${fmt(g.target)}.` + (g.months ? ` בקצב הנוכחי: כ־${g.months} חודשים.` : ' הגדר חיסכון חודשי כדי לראות זמן הגעה.');
  renderWeekly();
  renderReminder(r);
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
  const removed = state.expenses.find(x => x.id === +id);
  if (removed && removed.method === 'card') {
    state.settings.cardCharge = Math.max(0, Math.round(((+state.settings.cardCharge || 0) - (+removed.amount || 0)) * 100) / 100);
  }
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
  const imported = JSON.parse(await file.text());
  state = { ...structuredClone(defaults), ...imported,
    settings: { ...structuredClone(defaults.settings), ...(imported.settings || {}) } };
  save(); render();
});
const simDateInput = document.getElementById('simDate');
function syncInstallmentsField() {
  const enabled = document.getElementById('simMethod').value === 'card' &&
    document.getElementById('simRecurrence').value === 'once';
  const select = document.getElementById('simInstallments');
  select.disabled = !enabled;
  if (!enabled) select.value = '1';
  document.getElementById('simInstallmentsField').classList.toggle('disabled', !enabled);
}
document.getElementById('simMethod').addEventListener('change', syncInstallmentsField);
document.getElementById('simRecurrence').addEventListener('change', syncInstallmentsField);
function resetSimForm() {
  editingSimId = null;
  document.getElementById('simForm').reset();
  syncInstallmentsField();
  simDateInput.value = new Date().toISOString().slice(0, 10);
  document.getElementById('simSubmit').textContent = 'הוסף לסימולציה';
  document.getElementById('simCancelEdit').hidden = true;
}
document.getElementById('simForm').addEventListener('submit', e => {
  e.preventDefault();
  const item = {
    id: editingSimId || 'sim-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    title: document.getElementById('simTitle').value.trim() || 'הוצאה',
    amount: +document.getElementById('simAmount').value || 0,
    date: simDateInput.value || new Date().toISOString().slice(0, 10),
    recurrence: document.getElementById('simRecurrence').value,
    method: document.getElementById('simMethod').value,
    installments: Math.min(12, Math.max(1, +document.getElementById('simInstallments').value || 1)),
    enabled: true
  };
  if (item.amount <= 0) return;
  if (editingSimId) {
    const existing = sims.find(x => x.id === editingSimId);
    item.enabled = existing ? existing.enabled !== false : true;
    sims = sims.map(x => x.id === editingSimId ? item : x);
  } else {
    sims.push(item);
  }
  saveSims(); resetSimForm(); render();
});
document.getElementById('simCancelEdit').addEventListener('click', resetSimForm);
document.getElementById('simList').addEventListener('change', e => {
  const id = e.target.dataset.simToggle;
  if (!id) return;
  sims = sims.map(x => x.id === id ? { ...x, enabled: e.target.checked } : x);
  saveSims(); render();
});
document.getElementById('simList').addEventListener('click', e => {
  const act = e.target.dataset.simAct, id = e.target.dataset.simId;
  if (!act || !id) return;
  const item = sims.find(x => x.id === id);
  if (!item) return;
  if (act === 'del') {
    sims = sims.filter(x => x.id !== id);
    if (editingSimId === id) resetSimForm();
    saveSims(); render();
  } else if (act === 'postpone') {
    const d = HowMuchLeftCalc.addMonths(item.date ? new Date(item.date + 'T00:00:00') : new Date(), 1);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    sims = sims.map(x => x.id === id ? { ...x, date: iso } : x);
    saveSims(); render();
  } else if (act === 'edit') {
    editingSimId = id;
    document.getElementById('simTitle').value = item.title || '';
    document.getElementById('simAmount').value = item.amount;
    simDateInput.value = String(item.date || '').slice(0, 10);
    document.getElementById('simRecurrence').value = item.recurrence || 'once';
    document.getElementById('simMethod').value = item.method || 'card';
    document.getElementById('simInstallments').value = String(item.installments || 1);
    syncInstallmentsField();
    document.getElementById('simSubmit').textContent = 'שמור שינוי';
    document.getElementById('simCancelEdit').hidden = false;
    document.getElementById('simTitle').focus();
  } else if (act === 'real') {
    const monthlyNote = item.recurrence === 'monthly'
      ? ' זו הוצאה חודשית חוזרת — תירשם הוצאה אמיתית אחת של הסכום הזה.'
      : +item.installments > 1
        ? ` ההוצאה ב־${item.installments} תשלומים — תירשם הוצאה אמיתית אחת של הסכום המלא.`
        : '';
    if (!confirm(`להפוך את ״${item.title}״ (${fmt(item.amount)}) להוצאה אמיתית? היא תירשם בהוצאות ותוסר מהסימולטור.${monthlyNote}`)) return;
    if (item.method === 'card') {
      state.settings.cardCharge = Math.round(((+state.settings.cardCharge || 0) + (+item.amount || 0)) * 100) / 100;
    }
    state.expenses.push({
      id: Date.now(), amount: +item.amount || 0, title: item.title || 'הוצאה',
      category: 'אחר', method: item.method === 'card' ? 'card' : 'cash', date: new Date().toISOString()
    });
    sims = sims.filter(x => x.id !== id);
    if (editingSimId === id) resetSimForm();
    save(); saveSims(); render();
  }
});
document.getElementById('simClear').addEventListener('click', () => {
  if (!sims.length || !confirm('לנקות את כל ההוצאות מהסימולטור? הנתונים האמיתיים לא יושפעו.')) return;
  sims = []; resetSimForm(); saveSims(); render();
});

// ---- Cashew CSV import ----
let pendingCashew = null;
function renderCashewPreview(parsed, plan) {
  const box = document.getElementById('cashewPreview');
  const actions = document.getElementById('cashewActions');
  if (!parsed || parsed.error) {
    box.hidden = false; actions.hidden = true;
    box.innerHTML = '<p class="sim-warning danger">לא הצלחתי לקרוא את הקובץ. ודא שזה קובץ CSV מייצוא Cashew עם עמודות תאריך וסכום.</p>';
    return;
  }
  box.hidden = false; actions.hidden = false;
  const range = plan.dateFrom ? `${dateFmt(plan.dateFrom)} – ${dateFmt(plan.dateTo)}` : '—';
  box.innerHTML = `<h3>תצוגה מקדימה</h3><ul>
    <li>${parsed.transactions.length} הוצאות בקובץ · ${range} · סכום כולל ${fmt(plan.total)}</li>
    <li>כרטיס מהמחזור הנוכחי: ${plan.cardCurrent.length} (${fmt(plan.cardCurrentTotal)}) — יתווספו לחיוב הכרטיס הצפוי</li>
    <li>מזומן/עו״ש מהמחזור הנוכחי: ${plan.cashRecent.length} (${fmt(plan.cashRecentTotal)}) — יירשמו כהוצאות</li>
    <li>כפילויות שידולגו: ${plan.duplicates.length}</li>
    <li>ישנות שכבר חויבו/שוקפו ביתרה וידולגו: כרטיס ${plan.cardPast.length}, מזומן ${plan.cashOld.length}</li>
    <li>הכנסות שדולגו: ${parsed.skipped.income} · תיקוני מאזן: ${parsed.skipped.balanceCorrection} · שורות לא תקינות: ${parsed.skipped.invalid}</li>
  </ul>`;
}
document.getElementById('cashewFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  document.getElementById('cashewStatus').textContent = '';
  if (!file) return;
  const text = await file.text();
  const parsed = HowMuchLeftCashew.parseCashewCsv(text, {
    defaultMethod: document.getElementById('cashewDefaultMethod').value
  });
  const plan = parsed.error ? null
    : HowMuchLeftCashew.planImport(parsed.transactions, state.expenses, state.settings, new Date());
  pendingCashew = parsed.error ? null : { parsed, plan };
  renderCashewPreview(parsed, plan);
  e.target.value = '';
});
document.getElementById('cashewCancel').addEventListener('click', () => {
  pendingCashew = null;
  document.getElementById('cashewPreview').hidden = true;
  document.getElementById('cashewActions').hidden = true;
});
document.getElementById('cashewConfirm').addEventListener('click', () => {
  if (!pendingCashew) return;
  const { plan } = pendingCashew;
  // Card purchases in the current cycle raise the expected charge; they
  // are not also logged as expenses, so the balance is not hit twice.
  state.settings.cardCharge = Math.round(((+state.settings.cardCharge || 0) + plan.cardCurrentTotal) * 100) / 100;
  for (const tx of plan.cashRecent) {
    state.expenses.push({
      id: Date.now() + Math.random(), amount: tx.amount, title: tx.title,
      category: tx.category || 'אחר', date: tx.date + 'T12:00:00', source: 'cashew'
    });
  }
  document.getElementById('cashewStatus').textContent =
    `יובא: חיוב הכרטיס הצפוי עלה ב־${fmt(plan.cardCurrentTotal)}, נרשמו ${plan.cashRecent.length} הוצאות מזומן/עו״ש, דולגו ${plan.duplicates.length} כפילויות.`;
  pendingCashew = null;
  document.getElementById('cashewPreview').hidden = true;
  document.getElementById('cashewActions').hidden = true;
  save(); render();
});
document.querySelectorAll('[data-quick-method]').forEach(btn => {
  btn.addEventListener('click', () => {
    quickMethod = btn.dataset.quickMethod;
    document.querySelectorAll('[data-quick-method]').forEach(b => b.classList.toggle('active', b === btn));
  });
});
document.getElementById('quickForm').addEventListener('submit', e => {
  e.preventDefault();
  const amount = +document.getElementById('quickAmount').value || 0;
  if (amount <= 0) return;
  const title = document.getElementById('quickTitle').value.trim() || 'קנייה';
  if (quickMethod === 'card') {
    state.settings.cardCharge = Math.round(((+state.settings.cardCharge || 0) + amount) * 100) / 100;
  }
  state.expenses.push({
    id: Date.now(), amount, title, category: 'אחר',
    method: quickMethod, date: new Date().toISOString(), source: 'quick'
  });
  e.target.reset(); save(); render();
  const r = HowMuchLeftCalc.forecast(state.settings, state.expenses, new Date(), 35);
  const status = document.getElementById('quickStatus');
  status.textContent = quickMethod === 'card'
    ? `✓ נרשם: ${title} ${fmt(amount)} בכרטיס. החיוב הצפוי עלה ל־${fmt(state.settings.cardCharge)}, אחרי החיוב יישאר ${fmt(r.afterCardBalance)}.`
    : `✓ נרשם: ${title} ${fmt(amount)} במזומן/עו״ש. בטוח להוציא היום עכשיו ${fmt(r.safeDaily)}.`;
  status.classList.remove('pop'); void status.offsetWidth; status.classList.add('pop');
});
document.getElementById('reminderDismiss').addEventListener('click', () => {
  const rem = HowMuchLeftCalc.reminderFor(state.settings, null, new Date());
  reminderDismissedFor = new Date().toISOString().slice(0, 10) + (rem ? rem.type : '');
  document.getElementById('reminderCard').hidden = true;
});
document.getElementById('reminderNotifyBtn').addEventListener('click', async () => {
  if (!('Notification' in window)) return;
  try { await Notification.requestPermission(); } catch { /* ignore */ }
  render();
});
document.getElementById('reminderToggle').addEventListener('change', e => {
  state.settings.remindersEnabled = e.target.checked ? 1 : 0;
  save(); render();
});

document.getElementById('badgeToggle').addEventListener('change', e => {
  state.settings.badgeEnabled = e.target.checked ? 1 : 0;
  save(); render();
});

resetSimForm();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).catch(() => {});
render();
