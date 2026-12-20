'use strict';
// Оценка на кандидат-план: показатели, резултат по заявка, сравнение по целевия вектор.
const { EPS, round } = require('./util');

/** Допуск за „напълно доставено“: 10 Wh (закръгляния на мощността). */
const COMPLETE_TOL_KWH = 0.01;

function priceAt(tariff, slotStartMs) {
  if (!tariff) return null;
  const hour = new Date(slotStartMs).getUTCHours();
  for (const p of tariff.periods || []) {
    const inside = p.from_hour <= p.to_hour ? hour >= p.from_hour && hour < p.to_hour : hour >= p.from_hour || hour < p.to_hour;
    if (inside) return Number(p.price_per_kwh);
  }
  return Number(tariff.price_per_kwh);
}

function diagnose(r) {
  if (r.blocked) return { reason: 'POINT_UNAVAILABLE', message: 'Зарядната точка е неизправна/недостъпна – няма разпределена мощност.' };
  if (r.uses.length === 0) return { reason: 'DEADLINE_PASSED', message: 'Крайният срок е изтекъл или прозорецът за зареждане е празен.' };
  if (r.capKw * r.totalHours < r.remaining - COMPLETE_TOL_KWH) {
    return { reason: 'POINT_LIMIT_TOO_LOW', message: `Лимитът на точката (${r.capKw} kW) не позволява доставянето на ${r.remaining} kWh в зададения прозорец.` };
  }
  return { reason: 'INSUFFICIENT_CAPACITY', message: 'Общият капацитет на обекта не стига за пълно зареждане до крайния срок.' };
}

function evaluate(model, snapshot, P) {
  const n = model.reqs.length;
  const delivered = model.reqs.map((r, i) => r.uses.reduce((s, u, k) => s + P[i][k] * u.hours, 0));
  const siteUsed = new Array(model.T).fill(0);
  model.reqs.forEach((r, i) => r.uses.forEach((u, k) => { siteUsed[u.t] += P[i][k]; }));

  const results = [];
  const flags = [];
  model.reqs.forEach((r, i) => {
    if (r.remaining <= EPS) {
      results.push({ request_id: r.id, expected_kwh: 0, shortfall_kwh: 0, feasibility: 'feasible', reason: null });
      flags.push(true);
      return;
    }
    const expectedRaw = Math.min(delivered[i], r.remaining);
    if (r.remaining - expectedRaw <= COMPLETE_TOL_KWH) {
      results.push({ request_id: r.id, expected_kwh: round(r.remaining, 3), shortfall_kwh: 0, feasibility: 'feasible', reason: null });
      flags.push(true);
      return;
    }
    const expected = round(expectedRaw, 3);
    const { reason, message } = diagnose(r);
    results.push({
      request_id: r.id, expected_kwh: expected, shortfall_kwh: round(r.remaining - expected, 3),
      feasibility: expected > 0.001 ? 'partial' : 'infeasible', reason, message,
    });
    flags.push(false);
  });

  // Неизползван капацитет при търсене (приоритет 3) и разходи (приоритет 4)
  const cum = new Array(n).fill(0);
  let idle = 0;
  let cost = snapshot.tariff ? 0 : null;
  for (let t = 0; t < model.T; t++) {
    let demand = false;
    model.reqs.forEach((r, i) => {
      if (!r.active) return;
      if (r.uses.some((u) => u.t === t) && cum[i] < r.remaining - COMPLETE_TOL_KWH) demand = true;
    });
    if (demand) idle += Math.max(0, model.siteKw - siteUsed[t]);
    const price = priceAt(snapshot.tariff, model.t0 + t * model.slotMs);
    model.reqs.forEach((r, i) => {
      const k = r.uses.findIndex((u) => u.t === t);
      if (k < 0) return;
      const e = P[i][k] * r.uses[k].hours;
      cum[i] += e;
      if (cost !== null && price !== null) cost += e * price;
    });
  }

  const metrics = {
    completed_requests: flags.filter(Boolean).length,
    undelivered_kwh: round(results.reduce((s, r) => s + r.shortfall_kwh, 0), 3),
    idle_kw_with_demand: round(idle, 2),
    cost: cost === null ? null : round(cost, 2),
    delivered_kwh: round(results.reduce((s, r) => s + r.expected_kwh, 0), 3),
    peak_kw: round(Math.max(0, ...siteUsed), 2),
  };
  return { results, metrics, flags, siteUsed };
}

/** Лексикографско сравнение: <0 ако a е по-добър. Последен критерий – tie-break редът. */
function compareEvaluations(a, b) {
  if (a.metrics.completed_requests !== b.metrics.completed_requests) return b.metrics.completed_requests - a.metrics.completed_requests;
  if (Math.abs(a.metrics.undelivered_kwh - b.metrics.undelivered_kwh) > 1e-6) return a.metrics.undelivered_kwh - b.metrics.undelivered_kwh;
  if (Math.abs(a.metrics.idle_kw_with_demand - b.metrics.idle_kw_with_demand) > 1e-6) return a.metrics.idle_kw_with_demand - b.metrics.idle_kw_with_demand;
  if (a.metrics.cost !== null && b.metrics.cost !== null && Math.abs(a.metrics.cost - b.metrics.cost) > 1e-9) return a.metrics.cost - b.metrics.cost;
  for (let i = 0; i < a.flags.length; i++) {
    if (a.flags[i] !== b.flags[i]) return a.flags[i] ? -1 : 1; // предимство: по-ранен срок, после подаване, после id
  }
  return 0;
}

module.exports = { COMPLETE_TOL_KWH, priceAt, evaluate, compareEvaluations };
