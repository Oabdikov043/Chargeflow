'use strict';
// CF-11: plan(snapshot) – чиста, детерминистична функция без странични ефекти.
const crypto = require('crypto');
const { compactEarly, enforceMinPower, floorAll, repairPower, selectCompleted, solvePower } = require('./allocate');
const { compareEvaluations, evaluate } = require('./evaluate');
const { buildModel } = require('./model');
const { validatePlanInvariants } = require('./validate');
const { changeWarnings, requestWarnings, siteWarnings } = require('./warnings');

const ENGINE_NAME = 'planEngine';

// Кандидати (архитектура 4.1.2: „сравнение на няколко допустими варианта по целевия вектор“)
const STRATEGIES = [
  { // най-малко енергия първо → максимизира броя изпълнени заявки (приоритет 1)
    name: 'min-energy-first',
    order: (m) => m.reqs.map((_, i) => i).sort((a, b) => m.reqs[a].remaining - m.reqs[b].remaining || a - b),
  },
  { // по tie-break реда (краен срок → подаване → id)
    name: 'deadline-order',
    order: (m) => m.reqs.map((_, i) => i),
  },
];

function runStrategy(model, snapshot, strategy) {
  const chosen = selectCompleted(model, strategy.order(model));
  const P = solvePower(model, chosen);
  repairPower(model, P);
  compactEarly(model, P);
  const droppedByMin = enforceMinPower(model, P);
  floorAll(P);
  return { strategy: strategy.name, P, ev: evaluate(model, snapshot, P), droppedByMin };
}

function fingerprint(snapshot, config) {
  const canon = {
    now: snapshot.now, slot: snapshot.slot_minutes || 15, site: snapshot.site.available_kw,
    points: [...snapshot.points].sort((a, b) => a.id - b.id),
    requests: [...snapshot.requests].sort((a, b) => a.id - b.id),
    tariff: snapshot.tariff || null, previous: snapshot.previous || null, config,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canon)).digest('hex');
}

function plan(snapshot, config = {}) {
  const model = buildModel(snapshot, config);

  let best = null;
  for (const s of STRATEGIES) {
    const c = runStrategy(model, snapshot, s);
    if (!best || compareEvaluations(c.ev, best.ev) < 0) best = c; // при равенство остава по-ранният кандидат
  }

  const allocations = [];
  for (let t = 0; t < model.T; t++) {
    model.reqs.forEach((r, i) => {
      const k = r.uses.findIndex((u) => u.t === t);
      if (k >= 0 && best.P[i][k] > 0) {
        allocations.push({
          request_id: r.id,
          charge_point_id: r.pointId,
          slot_start: new Date(model.t0 + t * model.slotMs).toISOString(),
          power_kw: best.P[i][k],
        });
      }
    });
  }
  allocations.sort((a, b) => a.slot_start.localeCompare(b.slot_start) || a.request_id - b.request_id);

  const warnings = [...requestWarnings(model, best.ev), ...siteWarnings(model, best.ev)];
  if (best.droppedByMin > 0) {
    warnings.push({ code: 'MIN_POWER_DROPPED', severity: 'info', message: `${best.droppedByMin} разпределения под минималната мощност са пропуснати.` });
  }
  if (snapshot.previous) warnings.push(...changeWarnings(model, snapshot, best.ev, snapshot.previous));

  const result = {
    engine: ENGINE_NAME,
    strategy: best.strategy,
    fingerprint: fingerprint(snapshot, config),
    allocations,
    requests: [...best.ev.results].sort((a, b) => a.request_id - b.request_id),
    metrics: best.ev.metrics,
    warnings,
  };

  // Предпазна мрежа: никога не връщаме план, нарушаващ инвариантите
  const violations = validatePlanInvariants(snapshot, result);
  if (violations.length) throw new Error(`PLAN_SELF_CHECK_FAILED: ${violations.slice(0, 3).join(' ')}`);
  return result;
}

module.exports = { plan, ENGINE_NAME };
