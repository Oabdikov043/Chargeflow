'use strict';
// CF-12: нов автомобил, намален капацитет или отказ → нов валиден план + предупреждение.
const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, replan, applyChanges, validatePlanInvariants } = require('../planning');
const { at, five, points, req, slotTotals, snap, NOW } = require('./helpers.planning');

const codes = (r) => r.warnings.map((w) => w.code);
const byId = (r, id) => r.requests.find((x) => x.request_id === id);

test('CF-12 нов автомобил: валиден план и предупреждения', () => {
  const before = snap(20, points(3), [req(1, 30, 4), req(2, 30, 4)]);
  const after = applyChanges(before, { new_requests: [{ charge_point_id: 3, energy_kwh: 44, start_at: NOW, deadline_at: at(4) }] });
  const { before: b, after: a } = replan(before, after);
  assert.equal(b.metrics.completed_requests, 2);
  assert.deepEqual(validatePlanInvariants(after, a), []);
  assert.ok(Math.max(...slotTotals(a.allocations)) <= 20 + 1e-9);
  // 2×30 + 44 = 104 kWh > 80 kWh капацитет → двете по-малки се изпълняват, новата получава 20 kWh
  assert.equal(a.metrics.completed_requests, 2);
  assert.equal(byId(a, -1).feasibility, 'partial');
  assert.equal(byId(a, -1).expected_kwh, 20);
  assert.equal(a.metrics.undelivered_kwh, 24);
  for (const c of ['NEW_REQUEST', 'INSUFFICIENT_CAPACITY', 'DEMAND_EXCEEDS_CAPACITY']) assert.ok(codes(a).includes(c), c);
});

test('CF-12 намален капацитет 30 → 20 kW', () => {
  const before = snap(30, points(5), five());
  const after = applyChanges(before, { site_available_kw: 20 });
  const { before: b, after: a } = replan(before, after);
  assert.equal(b.metrics.completed_requests, 5);
  assert.deepEqual(validatePlanInvariants(after, a), []);
  assert.ok(Math.max(...slotTotals(a.allocations)) <= 20 + 1e-9);
  assert.equal(a.metrics.completed_requests, 4);
  assert.equal(a.metrics.undelivered_kwh, 20);
  assert.ok(codes(a).includes('CAPACITY_REDUCED'));
  assert.equal(a.warnings.find((w) => w.code === 'REQUEST_DEGRADED').request_id, 5);
});

test('CF-12 отказ на точка: 0 kW към нея, засегнатата заявка е неизпълнима', () => {
  const before = snap(30, points(5), five());
  const after = applyChanges(before, { point_status: [{ id: 3, status: 'faulted' }] });
  const { after: a } = replan(before, after);
  assert.deepEqual(validatePlanInvariants(after, a), []);
  assert.ok(a.allocations.every((x) => x.charge_point_id !== 3));
  assert.equal(byId(a, 3).feasibility, 'infeasible');
  assert.equal(byId(a, 3).reason, 'POINT_UNAVAILABLE');
  assert.equal(a.metrics.completed_requests, 4);
  for (const c of ['POINT_FAILED', 'POINT_UNAVAILABLE', 'REQUEST_DEGRADED']) assert.ok(codes(a).includes(c), c);
});

test('CF-12 намален лимит на точка', () => {
  const before = snap(30, points(2), [req(1, 20, 4), req(2, 20, 4)]);
  const after = applyChanges(before, { point_limits: [{ id: 1, limit_kw: 4 }] });
  const { after: a } = replan(before, after);
  assert.deepEqual(validatePlanInvariants(after, a), []);
  assert.ok(a.allocations.filter((x) => x.charge_point_id === 1).every((x) => x.power_kw <= 4));
  assert.equal(byId(a, 1).feasibility, 'partial');
  assert.equal(byId(a, 1).expected_kwh, 16);
  assert.ok(codes(a).includes('POINT_LIMIT_REDUCED'));
});

test('Препланирането е детерминистично (FR-29)', () => {
  const before = snap(30, points(5), five());
  const after = applyChanges(before, { site_available_kw: 20 });
  assert.deepEqual(replan(before, after), replan(before, after));
});

test('applyChanges не променя оригинала и отхвърля непозната точка', () => {
  const before = snap(30, points(2), [req(1, 10, 2)]);
  const copy = JSON.stringify(before);
  applyChanges(before, { site_available_kw: 10 });
  assert.equal(JSON.stringify(before), copy);
  assert.throws(() => applyChanges(before, { point_status: [{ id: 99, status: 'faulted' }] }), RangeError);
});

test('без „previous“ plan() не издава предупреждения за промяна', () => {
  const r = plan(snap(20, points(5), five()));
  assert.ok(!codes(r).some((c) => ['NEW_REQUEST', 'CAPACITY_REDUCED', 'POINT_FAILED', 'REQUEST_DEGRADED'].includes(c)));
});
