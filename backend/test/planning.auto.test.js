'use strict';
// CF-12 (интеграция с PostgreSQL): промяна на лимита на обекта, на лимита или статуса на точка
// → автоматично препланиране, нова версия на плана, предупреждения и известия.
// Изисква sql/schema.sql, 002_requests_sessions.sql и 003_plan_context.sql.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-that-is-at-least-32-characters';

const app = require('../server');
const pool = require('../config/db');

const RUN = `auto-${Date.now()}-${process.pid}`;
const inHours = (h) => new Date(Date.now() + h * 3600000).toISOString();
const users = {};
const points = {};
let server;
let baseUrl;
let originalSite;
const startedAt = new Date();

async function api(path, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function makeUser(key, role) {
  const email = `auto-${key}-${RUN}@example.com`;
  const password = 'TestPassword123!';
  const reg = await api('/api/auth/register', { method: 'POST', body: { name: `Test ${key}`, email, password } });
  assert.equal(reg.status, 201);
  if (role === 'client') { users[key] = { id: reg.body.user.id, token: reg.body.token }; return; }
  await pool.query('UPDATE users SET role=$1 WHERE id=$2', [role, reg.body.user.id]);
  const login = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  users[key] = { id: reg.body.user.id, token: login.body.token };
}

async function makePoint(key) {
  points[key] = (await pool.query(
    `INSERT INTO charge_points (code, location, connector_type, max_power_kw, current_limit_kw, status)
     VALUES ($1, 'Auto test', 'Type 2', 11, 11, 'available') RETURNING id`,
    [`A-${key}-${RUN}`.slice(0, 50)]
  )).rows[0].id;
}

const currentPlan = async () => (await api('/api/plans/current', { token: users.operator.token })).body.plan;
const planCodes = (plan) => plan.warnings.map((w) => w.code);
const setSite = (maxKw) => api('/api/site', {
  token: users.admin.token, method: 'PUT',
  body: { name: originalSite.name, address: originalSite.address, max_total_power_kw: maxKw, building_reserve_kw: 0, default_point_limit_kw: 11 },
});

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  originalSite = (await pool.query('SELECT * FROM site_settings WHERE id=1')).rows[0];
  await makeUser('client', 'client');
  await makeUser('operator', 'operator');
  await makeUser('admin', 'tech_admin');
  await makePoint('p1');
  await makePoint('p2');
});

test.after(async () => {
  const ids = Object.values(users).map((u) => u.id);
  const pointIds = Object.values(points);
  await pool.query(
    `UPDATE site_settings SET max_total_power_kw=$1, building_reserve_kw=$2, default_point_limit_kw=$3 WHERE id=1`,
    [originalSite.max_total_power_kw, originalSite.building_reserve_kw, originalSite.default_point_limit_kw]
  );
  await pool.query("DELETE FROM alerts WHERE source='planner' AND created_at >= $1 AND (charge_point_id = ANY($2) OR charge_point_id IS NULL)", [startedAt, pointIds]);
  await pool.query('DELETE FROM alerts WHERE request_id IN (SELECT id FROM charging_requests WHERE client_id = ANY($1))', [ids]);
  await pool.query('DELETE FROM plan_allocations WHERE charge_point_id = ANY($1)', [pointIds]);
  await pool.query('DELETE FROM charging_requests WHERE client_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM charge_points WHERE id = ANY($1)', [pointIds]);
  await pool.query('DELETE FROM events WHERE actor_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('подготовка: обект 20 kW и две заявки по 10 kWh → и двете изпълними', async () => {
  assert.equal((await setSite(20)).status, 200);
  for (const key of ['p1', 'p2']) {
    const res = await api('/api/requests', {
      token: users.client.token, method: 'POST',
      body: { charge_point_id: points[key], energy_kwh: 10, start_at: inHours(1), deadline_at: inHours(3) },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  }
  const plan = await currentPlan();
  assert.equal(plan.engine, 'manol-v1');
  assert.equal(plan.metrics.completed_requests, 2);
});

test('автоматично препланиране при намален лимит на обекта (20 → 8 kW)', async () => {
  const before = await currentPlan();
  const res = await setSite(8);
  assert.equal(res.status, 200);
  assert.equal(res.body.replan_ok, true);
  assert.equal(res.body.replan_required, false);

  const plan = await currentPlan();
  assert.equal(plan.version, before.version + 1);
  assert.equal(plan.trigger, 'site_limits_changed');
  assert.ok(planCodes(plan).includes('CAPACITY_REDUCED'), JSON.stringify(plan.warnings));
  assert.ok(plan.slots.every((s) => s.total_kw <= 8 + 1e-9), 'нито един интервал над 8 kW');
  // 8 kW × 2 h = 16 kWh < 20 kWh търсене
  assert.equal(plan.metrics.completed_requests, 1);
  assert.ok(planCodes(plan).includes('REQUEST_DEGRADED'));

  const alerts = (await api('/api/alerts?unread=true', { token: users.operator.token })).body;
  assert.ok(alerts.some((a) => a.code === 'CAPACITY_REDUCED'));
});

test('автоматично препланиране при отказ на точка (PATCH status → faulted)', async () => {
  assert.equal((await setSite(20)).status, 200);
  const before = await currentPlan();
  const res = await api(`/api/charge-points/${points.p2}/status`, { token: users.operator.token, method: 'PATCH', body: { status: 'faulted' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.replan_ok, true);

  const plan = await currentPlan();
  assert.equal(plan.version, before.version + 1);
  assert.equal(plan.trigger, 'point_status_changed');
  assert.ok(planCodes(plan).includes('POINT_FAILED'));
  assert.ok(planCodes(plan).includes('POINT_UNAVAILABLE'));
  assert.ok(plan.allocations.every((a) => a.charge_point_id !== points.p2), '0 kW към неизправната точка');

  const alerts = (await api('/api/alerts?unread=true', { token: users.operator.token })).body;
  assert.ok(alerts.some((a) => a.code === 'POINT_FAILED' && a.charge_point_id === points.p2));
});

test('автоматично препланиране при намален лимит на точка (PATCH power limit)', async () => {
  const before = await currentPlan();
  const res = await api(`/api/power/charge-points/${points.p1}/limit`, { token: users.admin.token, method: 'PATCH', body: { limit_kw: 3 } });
  assert.equal(res.status, 200);
  assert.equal(res.body.replan_ok, true);

  const plan = await currentPlan();
  assert.equal(plan.version, before.version + 1);
  assert.equal(plan.trigger, 'point_limit_changed');
  assert.ok(planCodes(plan).includes('POINT_LIMIT_REDUCED'));
  assert.ok(plan.allocations.filter((a) => a.charge_point_id === points.p1).every((a) => a.power_kw <= 3 + 1e-9));
});

test('без реална промяна няма ново препланиране', async () => {
  const before = await currentPlan();
  const same = await api(`/api/charge-points/${points.p2}/status`, { token: users.operator.token, method: 'PATCH', body: { status: 'faulted' } });
  assert.equal(same.status, 200);
  assert.equal(same.body.replan_ok, undefined);
  const sameLimit = await api(`/api/power/charge-points/${points.p1}/limit`, { token: users.admin.token, method: 'PATCH', body: { limit_kw: 3 } });
  assert.equal(sameLimit.body.replan_required, false);
  assert.equal((await currentPlan()).version, before.version);
});

test('ролите се спазват: клиент не може да променя лимита на обекта', async () => {
  const res = await api('/api/site', { token: users.client.token, method: 'PUT', body: {} });
  assert.equal(res.status, 403);
});
