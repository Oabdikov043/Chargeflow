// CF-09: договор с Planner-а и проверка на инвариантите (AC-03, AC-05, AC-06)
const test = require('node:test');
const assert = require('node:assert/strict');
const baseline = require('../services/baselinePlanner');
const { validatePlan } = require('../services/planningService');
const { getPlanningEngine, setPlanningEngine } = require('../services/planningEngine');

const NOW = '2026-12-20T10:00:00.000Z';
const at = (h) => new Date(new Date(NOW).getTime() + h * 3600000).toISOString();

function snapshot(siteKw, requests, statuses = {}) {
  return {
    now: NOW,
    slot_minutes: 15,
    site: { available_kw: siteKw },
    points: [1, 2, 3, 4, 5].map((id) => ({ id, code: `CP-0${id}`, status: statuses[id] || 'available', limit_kw: 11 })),
    requests,
  };
}

const fiveRequests = [1, 2, 3, 4, 5].map((id) => ({
  id, charge_point_id: id, status: 'accepted', remaining_kwh: 20,
  start_at: NOW, deadline_at: at(4), created_at: at(-1 + id * 0.01),
}));

function maxSlotTotal(result) {
  const perSlot = {};
  for (const a of result.allocations) perSlot[a.slot_start] = (perSlot[a.slot_start] || 0) + a.power_kw;
  return Math.max(0, ...Object.values(perSlot));
}

test('AC-03: 5×11 kW, лимит 30 kW → никой интервал не надвишава 30 kW / 11 kW', () => {
  const s = snapshot(30, fiveRequests);
  const r = baseline.plan(s);
  assert.deepEqual(validatePlan(s, r), []);
  assert.ok(maxSlotTotal(r) <= 30 + 1e-9);
  assert.ok(r.allocations.every((a) => a.power_kw <= 11));
  // 5×20 = 100 kWh търсене, 30 kW × 4 h = 120 kWh капацитет → всички изпълними
  assert.equal(r.metrics.completed_requests, 5);
  assert.equal(r.metrics.undelivered_kwh, 0);
});

test('AC-05: лимит 20 kW → нов допустим план, недостигът се показва', () => {
  const s = snapshot(20, fiveRequests);
  const r = baseline.plan(s);
  assert.deepEqual(validatePlan(s, r), []);
  assert.ok(maxSlotTotal(r) <= 20 + 1e-9);
  // капацитет 80 kWh < 100 kWh → 20 kWh недостиг
  assert.equal(r.metrics.undelivered_kwh, 20);
  assert.ok(r.requests.some((x) => x.feasibility !== 'feasible'));
});

test('AC-06: неизправна точка получава 0 kW, заявката е неизпълнима с причина', () => {
  const s = snapshot(30, fiveRequests, { 3: 'faulted' });
  const r = baseline.plan(s);
  assert.deepEqual(validatePlan(s, r), []);
  assert.ok(r.allocations.every((a) => a.charge_point_id !== 3));
  const req3 = r.requests.find((x) => x.request_id === 3);
  assert.equal(req3.feasibility, 'infeasible');
  assert.equal(req3.reason, 'POINT_UNAVAILABLE');
});

test('FR-29: детерминистичен резултат при еднакъв вход', () => {
  const s = snapshot(20, fiveRequests);
  assert.deepEqual(baseline.plan(s), baseline.plan(s));
});

test('validatePlan хваща план, който нарушава лимитите', () => {
  const s = snapshot(20, fiveRequests.slice(0, 2), { 2: 'offline' });
  const bad = {
    allocations: [
      { request_id: 1, charge_point_id: 1, slot_start: NOW, power_kw: 15 }, // > 11 kW на точката
      { request_id: 2, charge_point_id: 2, slot_start: NOW, power_kw: 8 }, // към offline точка; общо 23 > 20
    ],
    requests: [],
  };
  const v = validatePlan(s, bad);
  assert.ok(v.some((m) => m.includes('CP-01')));
  assert.ok(v.some((m) => m.includes('неизправна')));
  assert.ok(v.some((m) => m.includes('лимит 20')));
});

test('hook за алгоритъма на Манол: setPlanningEngine подменя engine-а', () => {
  assert.equal(getPlanningEngine().name, 'baseline-edf-v1');
  const fake = { name: 'manol-test', plan: () => ({ allocations: [], requests: [] }) };
  setPlanningEngine(fake);
  assert.equal(getPlanningEngine().name, 'manol-test');
  setPlanningEngine(null);
  assert.throws(() => setPlanningEngine({}), TypeError);
});

test('две поредни заявки на една колонка в общ 15-мин интервал не надвишават лимита ѝ', () => {
  // първата свършва в 10:05, втората започва в 10:05 – и двете попадат в интервала 10:00–10:15
  const snap = snapshot(100, [
    { id: 1, charge_point_id: 1, status: 'accepted', remaining_kwh: 50, start_at: NOW, deadline_at: at(5 / 60), created_at: at(-2) },
    { id: 2, charge_point_id: 1, status: 'accepted', remaining_kwh: 50, start_at: at(5 / 60), deadline_at: at(2), created_at: at(-1) },
  ]);
  const result = baseline.plan(snap);
  const perPointSlot = {};
  for (const a of result.allocations) {
    const k = `${a.charge_point_id}@${a.slot_start}`;
    perPointSlot[k] = (perPointSlot[k] || 0) + a.power_kw;
  }
  for (const total of Object.values(perPointSlot)) assert.ok(total <= 11 + 1e-9, `${total} kW > 11 kW`);
  assert.deepEqual(validatePlan(snap, result), []);
});
