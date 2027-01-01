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
      { type: 'card', label: 'חיוב כרטיס', amount: -(+s.cardCharge || 0), day: s.cardDay, once: true },
      { type: 'savings', label: 'הוראת חיסכון', amount: -(+s.savingsOrder || 0), day: s.savingsDay },
      { type: 'fixed', label: 'הוצאות קבועות', amount: -(+s.fixedMonthly || 0), day: s.fixedDay || 1 }
    ];
    const events = [];
    for (const def of defs) {
      if (!def.amount || !def.day) continue;
      let date = nextDayOfMonth(from, def.day);
      while (date <= end) {
        events.push({ ...def, date: date.toISOString() });
        if (def.once) break; // upcoming card charge only; next cycle starts from zero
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
  // { id, title, amount, date, recurrence: 'once'|'monthly', method: 'card'|'cash',
  //   installments: 1..12 (card only), enabled }
  // Cash hits the checking balance on its date. Card hits the first card
  // charge day strictly after the purchase date; with installments the amount
  // is split across that many consecutive monthly charges (last one takes
  // the rounding remainder). Disabled items are ignored.
  function simulationEvents(s, simItems, from, horizonDays) {
    const start = startOfDay(from);
    const end = addDays(start, horizonDays || 35);
    const out = [];
    for (const item of simItems || []) {
      const amount = +item.amount || 0;
      if (!item || item.enabled === false || amount <= 0) continue;
      const first = item.date ? startOfDay(item.date) : start;
      if (isNaN(first)) continue;
      const installments = item.method === 'card'
        ? Math.min(12, Math.max(1, Math.round(+item.installments || 1))) : 1;
      const monthly = item.recurrence === 'monthly' && installments === 1;
      const perInstallment = Math.round(amount / installments * 100) / 100;
      const series = installments > 1 ? installments : (monthly ? 60 : 1);
      for (let k = 0; k < series; k++) {
        const occurrence = (monthly || installments > 1) ? addMonths(first, k) : first;
        if (occurrence > end && installments === 1) break;
        let effective = item.method === 'card'
          ? nextDayOfMonth(addDays(occurrence, 1), s.cardDay || 10)
          : occurrence;
        if (effective < start) {
          if (monthly || installments > 1) continue; // past charges are gone
          effective = start; // a past one-off is treated as owed now
        }
        if (effective > end) {
          if (monthly || installments > 1) break;
          continue;
        }
        const part = installments > 1
          ? (k === installments - 1 ? Math.round((amount - perInstallment * (installments - 1)) * 100) / 100 : perInstallment)
          : amount;
        out.push({
          type: 'sim', simId: item.id, label: item.title || 'הוצאה',
          amount: -part, date: effective.toISOString(),
          ...(installments > 1 ? { installment: k + 1, installments } : {})
        });
      }
    }
    return out.sort((a, b) => new Date(a.date) - new Date(b.date));
  }
  // Card-frame utilization per billing cycle. The frame resets on the
  // charge day: the current cycle is the upcoming charge (expected charge
  // plus simulated card purchases landing on it); the next cycle starts
  // from zero, so a purchase after the charge day loads the next cycle,
  // not the current one. Installments appear in each cycle they hit.
  function cardCycles(s, simItems, today) {
    const from = startOfDay(today || new Date());
    const cardDay = s.cardDay || 10;
    const frame = +s.cardFrame || 0;
    const firstCharge = nextDayOfMonth(from, cardDay);
    const chargeDate = k => {
      const base = new Date(firstCharge.getFullYear(), firstCharge.getMonth() + k, 1);
      base.setDate(Math.min(cardDay, new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate()));
      return base;
    };
    const simEvents = simulationEvents(s, simItems, from, 400);
    const byCycle = new Map();
    let lastCycle = 1; // always show current + next
    for (const e of simEvents) {
      const d = startOfDay(e.date);
      let k = (d.getFullYear() - firstCharge.getFullYear()) * 12 + (d.getMonth() - firstCharge.getMonth());
      if (chargeDate(k).getTime() !== d.getTime()) continue;
      byCycle.set(k, (byCycle.get(k) || 0) - e.amount);
      if (e.installment || k <= 1) lastCycle = Math.max(lastCycle, k);
    }
    const cycles = [];
    for (let k = 0; k <= Math.min(lastCycle, 12); k++) {
      const baseAmount = k === 0 ? (+s.cardCharge || 0) : 0; // reset after charge day
      const simAmount = Math.round((byCycle.get(k) || 0) * 100) / 100;
      const total = Math.round((baseAmount + simAmount) * 100) / 100;
      cycles.push({
        index: k, chargeDate: chargeDate(k).toISOString(),
        base: baseAmount, simAmount, total, frame,
        remaining: frame - total,
        utilization: frame > 0 ? Math.round(total / frame * 100) : null,
        overFrame: frame > 0 && total > frame
      });
    }
    return cycles;
  }
  function forecast(s, expenses, today, horizonDays, simItems) {
    const from = startOfDay(today || new Date());
    const days = horizonDays || 35;
    const spent = (expenses || []).filter(e => e.method !== 'card').reduce((sum, e) => sum + (+e.amount || 0), 0);
    const cardSpent = (expenses || []).filter(e => e.method === 'card').reduce((sum, e) => sum + (+e.amount || 0), 0);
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
    const headroom = minPoint.balance + frame; // at the forecast low point
    const afterCardHeadroom = afterCard.balance + frame;
    const safetyBuffer = +s.safetyBuffer || 0;
    const safeTotal = Math.max(0, headroom - safetyBuffer);
    const daysToCard = Math.max(1, Math.round((cardDate - from) / DAY) + 1);
    return {
      spent, cardSpent, points, events, simEvents, minBalance: minPoint.balance, minDate: minPoint.date,
      afterCardBalance: afterCard.balance, cardDate: cardDate.toISOString(),
      headroom, minHeadroom: headroom, afterCardHeadroom, safeTotal, safeDaily: Math.floor(safeTotal / daysToCard),
      safeWeekly: Math.floor(safeTotal / Math.max(1, Math.ceil(daysToCard / 7))),
      daysToCard, withinFrame: minPoint.balance >= -frame,
      cardCycles: cardCycles(s, simItems, from)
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
        afterCardHeadroom: sim.afterCardHeadroom - base.afterCardHeadroom,
        safeDaily: sim.safeDaily - base.safeDaily,
        minBalance: sim.minBalance - base.minBalance
      },
      breachesFrame: !sim.withinFrame,
      newBreach: base.withinFrame && !sim.withinFrame,
      verdict: verdict(s, sim, simItems),
      goalImpact: goalImpact(s, simItems)
    };
  }
  // One-line verdict from the headroom left after the simulation:
  // below the frame -> 'no'; inside the safety buffer -> 'tight'; else 'yes'.
  function verdict(s, simForecast, simItems) {
    const active = (simItems || []).some(i => i && i.enabled !== false && +i.amount > 0);
    if (!active) return null;
    const headroom = simForecast.headroom;
    const buffer = Math.max(0, +s.safetyBuffer || 0);
    if (headroom < 0) return { level: 'no', label: 'לא עכשיו', headroom };
    if (headroom < buffer) return { level: 'tight', label: 'אפשר, אבל צפוף', headroom };
    return { level: 'yes', label: 'אפשר', headroom };
  }
  // How much the active simulations push the apartment goal back, assuming
  // every shekel spent is a shekel not saved. Monthly recurring items count
  // a full year. Delay is exact (total / monthly saving) plus whole months.
  function goalImpact(s, simItems) {
    const monthly = +s.monthlySaving || 0;
    let total = 0;
    for (const item of simItems || []) {
      if (!item || item.enabled === false || +item.amount <= 0) continue;
      total += item.recurrence === 'monthly' && !(+item.installments > 1)
        ? +item.amount * 12 : +item.amount;
    }
    const goal = goalProgress(s);
    if (total <= 0) return { total: 0, delayMonths: 0, monthsBefore: goal.months, monthsAfter: goal.months };
    if (monthly <= 0) return { total, delayMonths: null, monthsBefore: goal.months, monthsAfter: null };
    const monthsAfter = Math.ceil((goal.remaining + total) / monthly);
    return {
      total,
      delayMonths: Math.round(total / monthly * 10) / 10,
      monthsBefore: goal.months,
      monthsAfter
    };
  }

  // Last 7 days (including today) vs the safe daily budget. Card and cash
  // both count as spending here, even though card only hits the balance
  // on the charge day.
  function weeklySummary(s, expenses, today) {
    const end = startOfDay(today || new Date());
    const start = addDays(end, -6);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(start, i);
      const daySpent = (expenses || [])
        .filter(e => { const d = startOfDay(e.date); return !isNaN(d) && d.getTime() === date.getTime(); })
        .reduce((sum, e) => sum + (+e.amount || 0), 0);
      days.push({ date: date.toISOString(), spent: Math.round(daySpent * 100) / 100 });
    }
    const spent = Math.round(days.reduce((a, d) => a + d.spent, 0) * 100) / 100;
    const fc = forecast(s, expenses, end, 35);
    const dailyBudget = fc.safeDaily;
    const weeklyBudget = dailyBudget * 7;
    return {
      start: start.toISOString(), end: end.toISOString(), days, spent,
      dailyBudget, weeklyBudget,
      avgDaily: Math.round(spent / 7 * 100) / 100,
      remaining: weeklyBudget - spent,
      overBudget: spent > weeklyBudget,
      percent: weeklyBudget > 0 ? Math.round(spent / weeklyBudget * 100) : null
    };
  }
  // Local reminder for salary day / day before charge / charge day.
  // No server, so this only fires when the app is opened.
  function reminderFor(s, fc, today) {
    const now = startOfDay(today || new Date());
    const dom = now.getDate();
    const salaryDay = +s.salaryDay || 9, cardDay = +s.cardDay || 10;
    const headroom = fc ? fc.afterCardHeadroom : null;
    if (dom === cardDay) return { type: 'charge-today', title: 'היום יורד חיוב הכרטיס',
      body: `חיוב של ${Math.round(+s.cardCharge || 0)} ₪ יורד היום. המרווח מהמסגרת אחריו: ${headroom == null ? '—' : Math.round(headroom) + ' ₪'}.`, headroom };
    const tomorrow = addDays(now, 1);
    if (tomorrow.getDate() === cardDay) return { type: 'charge-tomorrow',
      title: dom === salaryDay ? 'השכר נכנס היום, מחר יורד החיוב' : 'מחר יורד חיוב הכרטיס',
      body: `${dom === salaryDay ? `שכר של ${Math.round(+s.salary || 0)} ₪ אמור להיכנס היום. ` : ''}מחר יורד חיוב של ${Math.round(+s.cardCharge || 0)} ₪. המרווח מהמסגרת אחריו: ${headroom == null ? '—' : Math.round(headroom) + ' ₪'}.`, headroom };
    if (dom === salaryDay) return { type: 'salary-today', title: 'השכר נכנס היום',
      body: `שכר של ${Math.round(+s.salary || 0)} ₪ אמור להיכנס היום. המרווח מהמסגרת אחרי החיוב: ${headroom == null ? '—' : Math.round(headroom) + ' ₪'}.`, headroom };
    return null;
  }
  return { startOfDay, addDays, addMonths, nextDayOfMonth, eventsFor, simulationEvents, cardCycles, forecast, simulate, verdict, goalImpact, goalProgress, weeklySummary, reminderFor };
});
