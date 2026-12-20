'use strict';
// CF-10/CF-11: числовите примери от docs/PLANNING_ALGORITHM_BG (ръчно изчислени очаквания).
const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, validatePlanInvariants } = require('../planning');
const { NOW, at, five, points, req, slotTotals, snap } = require('./helpers.planning');

const byId = (r, id) => r.requests.find((x) => x.request_id === id);

test('Пример 1 (AC-03): 5×20 kWh, 30 kW → всички изпълнени, ΣP ≤ 30, P ≤ 11', () => {
  const s = snap(30, points(5), five());
  const r = plan(s);
  assert.deepEqual(validatePlanInvariants(s, r), []);
  assert.equal(r.metrics.completed_requests, 5);
  assert.equal(r.metrics.undelivered_kwh, 0);
  assert.equal(r.metrics.delivered_kwh, 100);
  assert.ok(Math.max(...slotTotals(r.allocations)) <= 30);
  assert.ok(r.allocations.every((a) => a.power_kw <= 11));
  // 100 kWh / 7,5 kWh на интервал = 13⅓ → 13 интервала по 30 kW + 1 по 10 kW
  const totals = slotTotals(r.allocations);
  assert.equal(totals.length, 14);
  assert.ok(totals.slice(0, 13).every((v) => Math.abs(v - 30) < 1e-6));
  assert.ok(Math.abs(totals[13] - 10) < 1e-3);
  assert.equal(r.metrics.idle_kw_with_demand, 20);
});

test('Пример 2 (AC-05): лимит 20 kW → 4 изпълнени, 20 kWh недостиг, tie-break по подаване', () => {
  const s = snap(20, points(5), five());
  const r = plan(s);
  assert.deepEqual(validatePlanInvariants(s, r), []);
  assert.equal(r.metrics.completed_requests, 4);
  assert.equal(r.metrics.undelivered_kwh, 20);
  assert.ok(Math.max(...slotTotals(r.allocations)) <= 20 + 1e-9);
  assert.equal(byId(r, 5).feasibility, 'infeasible');
  assert.equal(byId(r, 5).reason, 'INSUFFICIENT_CAPACITY');
  for (const id of [1, 2, 3, 4]) assert.equal(byId(r, id).feasibility, 'feasible');
});

test('Пример 3 (приоритет 1 пред 2): 8, 3, 3 kWh при 10 kWh капацитет → изпълняват се двете малки', () => {
  const s = snap(10, points(3, 10), [req(1, 8, 1), req(2, 3, 1), req(3, 3, 1)]);
  const r = plan(s);
  assert.equal(r.metrics.completed_requests, 2);
  assert.equal(byId(r, 2).feasibility, 'feasible');
  assert.equal(byId(r, 3).feasibility, 'feasible');
  assert.equal(byId(r, 1).feasibility, 'partial');
  assert.equal(byId(r, 1).expected_kwh, 4);
  assert.equal(r.metrics.undelivered_kwh, 4);
  assert.equal(r.metrics.delivered_kwh, 10);
});

test('Пример 4 (лимит на точка): 50 и 30 kWh за 2 h на 11 kW → по 22 kWh, недостиг 36', () => {
  const s = snap(30, points(2), [req(1, 50, 2), req(2, 30, 2)]);
  const r = plan(s);
  assert.equal(r.metrics.completed_requests, 0);
  assert.equal(byId(r, 1).expected_kwh, 22);
  assert.equal(byId(r, 2).expected_kwh, 22);
  assert.equal(r.metrics.undelivered_kwh, 36);
  assert.equal(byId(r, 1).reason, 'POINT_LIMIT_TOO_LOW');
  assert.equal(r.metrics.idle_kw_with_demand, 64);
});

test('Пример 5 (приоритет 3): 5 kWh, 10 kW, 1 h → 10 kW + 10 kW, няма неизползван капацитет', () => {
  const r = plan(snap(10, points(1, 10), [req(1, 5, 1)]));
  assert.deepEqual(r.allocations.map((a) => a.power_kw), [10, 10]);
  assert.equal(r.allocations[0].slot_start, NOW);
  assert.equal(r.metrics.idle_kw_with_demand, 0);
});

test('Пример 6 (приоритет 4): разходът е 5 kWh × тарифа', () => {
  const flat = plan(snap(10, points(1, 10), [req(1, 5, 1)], { tariff: { price_per_kwh: 0.2 } }));
  assert.equal(flat.metrics.cost, 1);
  const tou = plan(snap(10, points(1, 10), [req(1, 5, 1)], {
    tariff: { price_per_kwh: 0.1, periods: [{ from_hour: 10, to_hour: 11, price_per_kwh: 0.3 }] },
  }));
  assert.equal(tou.metrics.cost, 1.5);
  assert.equal(plan(snap(10, points(1, 10), [req(1, 5, 1)])).metrics.cost, null);
});

test('Пример 7 (tie-break): краен срок → подаване → id', () => {
  let r = plan(snap(10, points(2, 10), [req(1, 10, 1, { created_at: NOW }), req(2, 10, 1, { created_at: NOW })]));
  assert.equal(byId(r, 1).feasibility, 'feasible');
  assert.equal(byId(r, 2).feasibility, 'infeasible');
  r = plan(snap(10, points(2, 10), [req(1, 10, 1, { created_at: at(-0.5) }), req(2, 10, 1, { created_at: at(-1) })]));
  assert.equal(byId(r, 2).feasibility, 'feasible');
  assert.equal(byId(r, 1).feasibility, 'infeasible');
});

test('Пример 8 (минимална мощност): p=0 или p>=min', () => {
  const pts = points(1, 10).map((p) => ({ ...p, min_kw: 4 }));
  const s = snap(10, pts, [req(1, 0.5, 1)]);
  const r = plan(s);
  assert.deepEqual(validatePlanInvariants(s, r), []);
  assert.ok(r.allocations.every((a) => a.power_kw >= 4));
});
