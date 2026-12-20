'use strict';
// POST /api/planner/preview: роли, валидация, без запис в базата.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createPlannerRouter } = require('../planning/router');
const { five, points, snap } = require('./helpers.planning');

const fakeAuth = (req, res, next) => {
  const role = req.headers['x-role'];
  if (!role) return res.status(401).json({ error: 'Липсва токен.' });
  req.user = { role: String(role) };
  return next();
};
const fakeAuthorize = (...roles) => (req, res, next) => (req.user && roles.includes(req.user.role)
  ? next()
  : res.status(403).json({ error: 'Нямате права.' }));

async function withServer(fn) {
  const app = express();
  app.use(express.json());
  app.use('/api/planner', createPlannerRouter({
    authenticate: fakeAuth, authorize: fakeAuthorize,
    loadSnapshot: async () => snap(30, points(5), five()),
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}/api/planner/preview`;
  try {
    await fn(async (body, role) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(role ? { 'x-role': role } : {}) },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('preview: 401 без токен, 403 за клиент', async () => {
  await withServer(async (call) => {
    assert.equal((await call({}, undefined)).status, 401);
    assert.equal((await call({}, 'client')).status, 403);
  });
});

test('preview: намален капацитет → before/after и предупреждения', async () => {
  await withServer(async (call) => {
    const { status, json } = await call({ changes: { site_available_kw: 20 } }, 'operator');
    assert.equal(status, 200);
    assert.equal(json.hypothetical, true);
    assert.equal(json.before.metrics.completed_requests, 5);
    assert.equal(json.after.metrics.completed_requests, 4);
    assert.ok(json.after.warnings.some((w) => w.code === 'CAPACITY_REDUCED'));
    assert.ok(json.after.slots.every((s) => s.total_kw <= 20 + 1e-9));
  });
});

test('preview: отказ на точка, нов автомобил; 422 при невалидни данни', async () => {
  await withServer(async (call) => {
    const fail = await call({ changes: { point_status: [{ id: 2, status: 'faulted' }] } }, 'tech_admin');
    assert.equal(fail.status, 200);
    assert.ok(fail.json.after.warnings.some((w) => w.code === 'POINT_FAILED'));

    const add = await call({ changes: { new_requests: [{ charge_point_id: 1, energy_kwh: 5, start_at: '2026-12-20T10:00:00.000Z', deadline_at: '2026-12-20T12:00:00.000Z' }] } }, 'operator');
    assert.equal(add.status, 200);
    assert.ok(add.json.after.warnings.some((w) => w.code === 'NEW_REQUEST'));

    assert.equal((await call({ changes: { site_available_kw: -5 } }, 'operator')).status, 422);
    assert.equal((await call({ changes: { point_status: [{ id: 99, status: 'faulted' }] } }, 'operator')).status, 422);
    assert.equal((await call({ snapshot: { now: 'x' } }, 'operator')).status, 422);
  });
});
