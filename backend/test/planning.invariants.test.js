'use strict';
// CF-11: плановете никога не надвишават общия/индивидуалните лимити (рандомизирани сценарии).
const test = require('node:test');
const assert = require('node:assert/strict');
const planner = require('../planning');
const baseline = require('../services/baselinePlanner');
const { validatePlan } = require('../services/planningService');
const { NOW, at, five, mulberry32, points, req, snap } = require('./helpers.planning');

const { plan, validatePlanInvariants } = planner;

function randomSnapshot(rand, aligned) {
  const nPoints = 1 + Math.floor(rand() * 6);
  const statuses = ['available', 'available', 'available', 'charging', 'faulted', 'offline'];
  const pts = Array.from({ length: nPoints }, (_, i) => ({
    id: i + 1, code: `CP-${i + 1}`, status: statuses[Math.floor(rand() * statuses.length)],
    limit_kw: [3.7, 7.4, 11, 22][Math.floor(rand() * 4)],
  }));
  const now = new Date(Date.parse(NOW) + (aligned ? 0 : Math.floor(rand() * 15 * 60000))).toISOString();
  const quant = aligned ? 15 * 60000 : 60000;
  const n = Math.floor(rand() * 11);
  const reqs = [];
  for (let i = 1; i <= n; i++) {
    const start = Date.parse(now) + Math.floor(rand() * 8) * quant * (aligned ? 1 : 3) * (rand() < 0.5 ? 0 : 1);
    const dur = (2 + Math.floor(rand() * 24)) * quant;
    reqs.push({
      id: i, charge_point_id: 1 + Math.floor(rand() * nPoints), status: 'accepted',
      remaining_kwh: Math.round(rand() * 400) / 10,
      start_at: new Date(start).toISOString(), deadline_at: new Date(start + dur).toISOString(),
      created_at: new Date(Date.parse(now) - Math.floor(rand() * 100) * 60000).toISOString(),
    });
  }
  return { now, slot_minutes: 15, site: { available_kw: Math.round(rand() * 60) }, points: pts, requests: reqs };
}

test('300 случайни сценария: инварианти, валидатор на planningService и детерминизъм', () => {
  const rand = mulberry32(20261220);
  for (let k = 0; k < 300; k++) {
    const s = randomSnapshot(rand, k % 2 === 0);
    const r = plan(s);
    assert.deepEqual(validatePlanInvariants(s, r), [], `сценарий ${k}`);
    assert.deepEqual(validatePlan(s, r), [], `planningService.validatePlan, сценарий ${k}`);
    assert.deepEqual(plan(JSON.parse(JSON.stringify(s))), r, `детерминизъм, сценарий ${k}`);
    assert.equal(r.requests.length, s.requests.length);
    for (const x of r.requests) assert.ok(x.shortfall_kwh >= 0 && x.expected_kwh >= 0);
  }
});

test('подравнени сценарии: не по-малко изпълнени заявки от временния EDF planner', () => {
  const rand = mulberry32(7);
  for (let k = 0; k < 150; k++) {
    const s = randomSnapshot(rand, true);
    const mine = plan(s).metrics;
    const base = baseline.plan(s).metrics;
    assert.ok(mine.completed_requests >= base.completed_requests, `сценарий ${k}: ${mine.completed_requests} < ${base.completed_requests}`);
  }
});

test('две последователни заявки на една точка в общ интервал не надвишават лимита ѝ', () => {
  const s = snap(100, points(1), [
    req(1, 50, 5 / 60, { charge_point_id: 1, created_at: at(-2) }),
    req(2, 50, 2, { charge_point_id: 1, start_at: at(5 / 60), created_at: at(-1) }),
  ]);
  const r = plan(s);
  assert.deepEqual(validatePlan(s, r), []);
  assert.deepEqual(validatePlanInvariants(s, r), []);
});

test('текущият интервал е започнал (now = 10:07): планира се само оставащата му част', () => {
  const now = '2026-12-20T10:07:00.000Z';
  const s = { ...snap(10, points(1, 10), [req(1, 5, 1, { start_at: now, deadline_at: '2026-12-20T11:00:00.000Z' })]), now };
  const r = plan(s);
  assert.deepEqual(validatePlanInvariants(s, r), []);
  assert.equal(r.allocations[0].slot_start, '2026-12-20T10:00:00.000Z');
  assert.equal(r.requests[0].feasibility, 'feasible');
});

test('ограничение на автомобила се спазва; неизправна точка получава 0', () => {
  const s = snap(30, points(3, 11, { 3: 'faulted' }), [req(1, 8, 2, { vehicle_max_kw: 4 }), req(2, 5, 2), req(3, 5, 2)]);
  const r = plan(s);
  assert.ok(r.allocations.filter((a) => a.request_id === 1).every((a) => a.power_kw <= 4));
  assert.ok(r.allocations.every((a) => a.charge_point_id !== 3));
  assert.equal(r.requests.find((x) => x.request_id === 1).feasibility, 'feasible');
});

test('гранични случаи: изтекъл срок, нулева нужда, непозната точка, празен вход', () => {
  const s = snap(10, points(2), [req(1, 5, -1), req(2, 0, 2), { ...req(3, 5, 2), charge_point_id: 99 }]);
  const r = plan(s);
  const by = (id) => r.requests.find((x) => x.request_id === id);
  assert.equal(by(1).reason, 'DEADLINE_PASSED');
  assert.equal(by(2).feasibility, 'feasible');
  assert.equal(by(3).reason, 'POINT_UNAVAILABLE');
  assert.equal(r.allocations.length, 0);
  assert.deepEqual(plan(snap(10, points(1), [])).allocations, []);
});

test('хоризонтът се ограничава и това се съобщава', () => {
  const r = plan(snap(10, points(1, 10), [req(1, 5, 24 * 30)]), { max_horizon_slots: 96 });
  assert.ok(r.warnings.some((w) => w.code === 'HORIZON_TRUNCATED'));
  assert.ok(r.allocations.every((a) => Date.parse(a.slot_start) < Date.parse(NOW) + 96 * 900000));
});

test('невалиден вход → TypeError', () => {
  assert.throws(() => plan({}), TypeError);
  assert.throws(() => plan({ ...snap(10, points(1), []), now: 'не-дата' }), TypeError);
  assert.throws(() => plan(snap(10, points(1), [req(1, 5, 1), req(1, 5, 1)])), /Дублирана/);
});

test('plan() не променя входа', () => {
  const s = snap(20, points(5), five());
  const copy = JSON.stringify(s);
  plan(s);
  assert.equal(JSON.stringify(s), copy);
});

test('договор с planningEngine: name и plan', () => {
  assert.equal(planner.name, 'manol-v1');
  assert.equal(typeof planner.plan, 'function');
});
