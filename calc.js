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
  function addMonths(d, n) {
    const base = startOfDay(d);
    const day = base.getDate();
    const target = new Date(base.getFullYear(), base.getMonth() + n, 1);
    target.setDate(Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
    return target;
  }
  // Hypothetical "what if" expenses. Each item:
  // { id, title, amount, date, recurrence: 'once'|'monthly', method: 'card'|'cash', enabled }
  // Cash hits the checking balance on its date. Card hits the first card
  // charge day strictly after the purchase date. Disabled items are ignored.
  function simulationEvents(s, simItems, from, horizonDays) {
    const start = startOfDay(from);
    const end = addDays(start, horizonDays || 35);
    const out = [];
    for (const item of simItems || []) {
      const amount = +item.amount || 0;
      if (!item || item.enabled === false || amount <= 0) continue;
      const first = item.date ? startOfDay(item.date) : start;
      if (isNaN(first)) continue;
      const monthly = item.recurrence === 'monthly';
      for (let k = 0; k < 60; k++) {
        const occurrence = monthly ? addMonths(first, k) : first;
        if (!monthly && k > 0) break;
        if (occurrence > end) break;
        let effective = item.method === 'card'
          ? nextDayOfMonth(addDays(occurrence, 1), s.cardDay || 10)
          : occurrence;
        if (effective < start) {
          if (monthly) continue; // past occurrences of a recurring item are gone
          effective = start; // a past one-off is treated as owed now
        }
        if (effective > end) {
          if (monthly) break;
          continue;
        }
        out.push({
          type: 'sim', simId: item.id, label: item.title || 'הוצאה',
          amount: -amount, date: effective.toISOString()
        });
      }
    }
    return out.sort((a, b) => new Date(a.date) - new Date(b.date));
  }
  function forecast(s, expenses, today, horizonDays, simItems) {
    const from = startOfDay(today || new Date());
    const days = horizonDays || 35;
    const spent = (expenses || []).reduce((sum, e) => sum + (+e.amount || 0), 0);
    let balance = (+s.balance || 0) - spent;
    const events = eventsFor(s, from, days);
    const simEvents = simulationEvents(s, simItems, from, days);
    const points = [];
    for (let i = 0; i <= days; i++) {
      const date = addDays(from, i);
      const todays = events.filter(e => startOfDay(e.date).getTime() === date.getTime());
      for (const e of todays) balance += e.amount;
      for (const e of simEvents) {
        if (startOfDay(e.date).getTime() === date.getTime()) balance += e.amount;
      }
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
      spent, points, events, simEvents, minBalance: minPoint.balance, minDate: minPoint.date,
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
  // Before/after comparison. Pure: never mutates settings, expenses or simItems.
  function simulate(s, expenses, simItems, today, horizonDays) {
    const base = forecast(s, expenses, today, horizonDays);
    const sim = forecast(s, expenses, today, horizonDays, simItems);
    return {
      base, sim,
      activeCount: (simItems || []).filter(i => i && i.enabled !== false && +i.amount > 0).length,
      delta: {
        afterCard: sim.afterCardBalance - base.afterCardBalance,
        headroom: sim.headroom - base.headroom,
        safeDaily: sim.safeDaily - base.safeDaily,
        minBalance: sim.minBalance - base.minBalance
      },
      breachesFrame: !sim.withinFrame,
      newBreach: base.withinFrame && !sim.withinFrame
    };
  }
  return { startOfDay, addDays, addMonths, nextDayOfMonth, eventsFor, simulationEvents, forecast, simulate, goalProgress };
});
