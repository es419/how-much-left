(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HowMuchLeftCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  function startOfDay(d) { const x = new Date(d); x.setHours(0,0,0,0); return x; }
  function addDays(d, n) { return new Date(startOfDay(d).getTime() + n * DAY); }
  function nextDayOfMonth(from, day) {
    const base = startOfDay(from);
    const y = base.getFullYear(), m = base.getMonth();
    const make = (yy, mm) => new Date(yy, mm, Math.min(day, new Date(yy, mm + 1, 0).getDate()));
    let candidate = make(y, m);
    if (candidate < base) candidate = make(y, m + 1);
    return candidate;
  }
  function eventsFor(s, from, horizonDays) {
    const end = addDays(from, horizonDays);
    const defs = [
      { type: 'salary', label: 'שכר', amount: +s.salary || 0, day: s.salaryDay },
      { type: 'card', label: 'חיוב כרטיס', amount: -(+s.cardCharge || 0), day: s.cardDay },
      { type: 'savings', label: 'הוראת חיסכון', amount: -(+s.savingsOrder || 0), day: s.savingsDay },
      { type: 'fixed', label: 'הוצאות קבועות', amount: -(+s.fixedMonthly || 0), day: s.fixedDay || 1 }
    ];
    const events = [];
    for (const def of defs) {
      if (!def.amount || !def.day) continue;
      let date = nextDayOfMonth(from, def.day);
      while (date <= end) {
        events.push({ ...def, date: date.toISOString() });
        date = nextDayOfMonth(addDays(date, 1), def.day);
      }
    }
    return events.sort((a, b) => new Date(a.date) - new Date(b.date));
  }
  function forecast(s, expenses, today, horizonDays) {
    const from = startOfDay(today || new Date());
    const days = horizonDays || 35;
    const spent = (expenses || []).reduce((sum, e) => sum + (+e.amount || 0), 0);
    let balance = (+s.balance || 0) - spent;
    const events = eventsFor(s, from, days);
    const points = [];
    for (let i = 0; i <= days; i++) {
      const date = addDays(from, i);
      const todays = events.filter(e => startOfDay(e.date).getTime() === date.getTime());
      for (const e of todays) balance += e.amount;
      points.push({ date: date.toISOString(), balance: Math.round(balance), events: todays.map(e => e.label) });
    }
    const minPoint = points.reduce((a, b) => b.balance < a.balance ? b : a, points[0]);
    const cardDate = nextDayOfMonth(from, s.cardDay || 10);
    const afterCard = points.find(p => startOfDay(p.date) >= cardDate) || points[points.length - 1];
    const frame = +s.creditFrame || 0;
    const headroom = minPoint.balance + frame;
    const safetyBuffer = +s.safetyBuffer || 0;
    const safeTotal = Math.max(0, headroom - safetyBuffer);
    const daysToCard = Math.max(1, Math.round((cardDate - from) / DAY) + 1);
    return {
      spent, points, events, minBalance: minPoint.balance, minDate: minPoint.date,
      afterCardBalance: afterCard.balance, cardDate: cardDate.toISOString(),
      headroom, safeTotal, safeDaily: Math.floor(safeTotal / daysToCard),
      safeWeekly: Math.floor(safeTotal / Math.max(1, Math.ceil(daysToCard / 7))),
      daysToCard, withinFrame: minPoint.balance >= -frame
    };
  }
  function goalProgress(s) {
    const target = +s.goalTarget || 0, saved = +s.goalSaved || 0, monthly = +s.monthlySaving || 0;
    const remaining = Math.max(0, target - saved);
    return {
      target, saved, remaining,
      percent: target > 0 ? Math.min(100, Math.round(saved / target * 100)) : 0,
      months: remaining === 0 ? 0 : monthly > 0 ? Math.ceil(remaining / monthly) : null
    };
  }
  return { startOfDay, addDays, nextDayOfMonth, eventsFor, forecast, goalProgress };
});
