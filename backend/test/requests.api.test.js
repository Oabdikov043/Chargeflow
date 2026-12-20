// Интеграционни тестове с реална PostgreSQL база (CF-07/08/09/17/18).
// Изискват изпълнени sql/schema.sql и sql/002_requests_sessions.sql и .env с DB_* променливи.
// Тестът създава собствени потребители и зарядни точки и ги изтрива накрая.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-that-is-at-least-32-characters';

const app = require('../server');
const pool = require('../config/db');
const { setPlanningEngine } = require('../services/planningEngine');

const RUN = `${Date.now()}-${process.pid}`;
let server;
let baseUrl;
const users = {};
const points = {};
let originalTariff;

const inHours = (h) => new Date(Date.now() + h * 3600000).toISOString();

async function api(path, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function makeUser(key, role) {
  const email = `viktor-${key}-${RUN}@example.com`;
  const password = 'TestPassword123!';
  const reg = await api('/api/auth/register', { method: 'POST', body: { name: `Test ${key}`, email, password } });
  assert.equal(reg.status, 201);
  if (role !== 'client') await pool.query('UPDATE users SET role=$1 WHERE id=$2', [role, reg.body.user.id]);
  const login = role === 'client' ? reg : await api('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(login.status, role === 'client' ? 201 : 200);
  users[key] = { id: reg.body.user.id, token: login.body.token };
}

async function makePoint(key, status = 'available') {
  const row = (await pool.query(
    `INSERT INTO charge_points (code, location, connector_type, max_power_kw, current_limit_kw, status)
     VALUES ($1, 'Test zone', 'Type 2', 11, 11, $2) RETURNING id`,
    [`T-${key}-${RUN}`.slice(0, 50), status]
  )).rows[0];
  points[key] = row.id;
}

const createRequest = (token, body) => api('/api/requests', { token, method: 'POST', body });

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  await makeUser('clientA', 'client');
  await makeUser('clientB', 'client');
  await makeUser('operator', 'operator');
  await makeUser('admin', 'tech_admin');
  for (const key of ['p1', 'race', 'life', 'partial', 'intr']) await makePoint(key);
  await makePoint('broken', 'faulted');
  originalTariff = (await pool.query('SELECT price_per_kwh FROM tariff_settings WHERE id=1')).rows[0].price_per_kwh;
});

test.after(async () => {
  setPlanningEngine(null);
  const ids = Object.values(users).map((u) => u.id);
  const pointIds = Object.values(points);
  if (originalTariff !== undefined) await pool.query('UPDATE tariff_settings SET price_per_kwh=$1 WHERE id=1', [originalTariff]);
  await pool.query('DELETE FROM alerts WHERE charge_point_id = ANY($1) OR request_id IN (SELECT id FROM charging_requests WHERE client_id = ANY($2))', [pointIds, ids]);
  await pool.query("DELETE FROM alerts WHERE code = 'PLANNER_INVALID_PLAN' AND message LIKE '%broken-engine%'");
  await pool.query('DELETE FROM plan_allocations WHERE charge_point_id = ANY($1)', [pointIds]);
  await pool.query('DELETE FROM charging_requests WHERE client_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM charge_points WHERE id = ANY($1)', [pointIds]);
  await pool.query('DELETE FROM events WHERE actor_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('без токен → 401; невалидни данни → 400 с конкретна причина', async () => {
  assert.equal((await api('/api/requests')).status, 401);
  const bad = await createRequest(users.clientA.token, { energy_kwh: -5, deadline_at: inHours(2) });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'VALIDATION_ERROR');
  assert.ok(bad.body.details.energy_kwh);
  const badDeadline = await createRequest(users.clientA.token, { energy_kwh: 5, start_at: inHours(3), deadline_at: inHours(2) });
  assert.equal(badDeadline.status, 400);
  assert.ok(badDeadline.body.details.deadline_at);
});

test('CF-08/09: нова заявка → 201, преизчислен план и очакван резултат', async () => {
  const res = await createRequest(users.clientA.token, {
    charge_point_id: points.p1, energy_kwh: 10, start_at: inHours(1), deadline_at: inHours(5),
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.status, 'submitted');
  assert.equal(res.body.request.charge_point_id, points.p1);
  assert.ok(res.body.plan && Number.isInteger(res.body.plan.version));
  assert.ok(['feasible', 'partial', 'infeasible'].includes(res.body.expected.feasibility));
  assert.equal(typeof res.body.expected.expected_kwh, 'number');
});

test('FR-17: припокриваща се резервация на същата точка → 409', async () => {
  const res = await createRequest(users.clientB.token, {
    charge_point_id: points.p1, energy_kwh: 5, start_at: inHours(2), deadline_at: inHours(3),
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'RESERVATION_CONFLICT');
  // Непрепокриващ се интервал на същата точка е разрешен
  const later = await createRequest(users.clientB.token, {
    charge_point_id: points.p1, energy_kwh: 5, start_at: inHours(5), deadline_at: inHours(6),
  });
  assert.equal(later.status, 201);
});

test('AC-07 / NFR-04: 10 едновременни опита за една точка → точно 1 успешен', async () => {
  const body = { charge_point_id: points.race, energy_kwh: 5, start_at: inHours(10), deadline_at: inHours(12) };
  const results = await Promise.all(Array.from({ length: 10 }, () => createRequest(users.clientA.token, body)));
  const created = results.filter((r) => r.status === 201);
  const conflicts = results.filter((r) => r.status === 409);
  assert.equal(created.length, 1, JSON.stringify(results.map((r) => r.status)));
  assert.equal(conflicts.length, 9);
  const active = await pool.query(
    "SELECT COUNT(*)::int AS c FROM charging_requests WHERE charge_point_id=$1 AND status IN ('submitted','accepted','in_progress')",
    [points.race]
  );
  assert.equal(active.rows[0].c, 1);
});

test('неизправна точка → 409 POINT_UNAVAILABLE', async () => {
  const res = await createRequest(users.clientA.token, { charge_point_id: points.broken, energy_kwh: 5, deadline_at: inHours(2) });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'POINT_UNAVAILABLE');
});

test('AC-02: клиент не вижда чужда заявка и не може да приема', async () => {
  const own = await createRequest(users.clientA.token, { charge_point_id: points.p1, energy_kwh: 3, start_at: inHours(20), deadline_at: inHours(21) });
  assert.equal(own.status, 201);
  const id = own.body.request.id;
  assert.equal((await api(`/api/requests/${id}`, { token: users.clientB.token })).status, 404);
  assert.equal((await api(`/api/requests/${id}/cancel`, { token: users.clientB.token, method: 'POST' })).status, 404);
  const listB = await api('/api/requests', { token: users.clientB.token });
  assert.ok(listB.body.every((r) => r.client_id === users.clientB.id));
  assert.equal((await api(`/api/requests/${id}/accept`, { token: users.clientA.token, method: 'POST' })).status, 403);
  // собственикът може да отмени, след което отмяната е недопустим преход
  const cancel = await api(`/api/requests/${id}/cancel`, { token: users.clientA.token, method: 'POST' });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.request.status, 'cancelled');
  const again = await api(`/api/requests/${id}/cancel`, { token: users.clientA.token, method: 'POST' });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'INVALID_TRANSITION');
});

test('CF-07/09/18: пълен жизнен цикъл заявка → сесия → отчет с цена', async () => {
  const tariff = await api('/api/reports/tariff', { token: users.admin.token, method: 'PUT', body: { price_per_kwh: 0.3 } });
  assert.equal(tariff.status, 200);
  assert.equal((await api('/api/reports/tariff', { token: users.operator.token, method: 'PUT', body: { price_per_kwh: 1 } })).status, 403);

  const created = await createRequest(users.clientA.token, { charge_point_id: points.life, energy_kwh: 8, deadline_at: inHours(3) });
  assert.equal(created.status, 201);
  const id = created.body.request.id;
  const op = users.operator.token;

  const early = await api(`/api/requests/${id}/start`, { token: op, method: 'POST' });
  assert.equal(early.status, 409, 'submitted → in_progress е недопустим');
  assert.equal(early.body.code, 'INVALID_TRANSITION');

  const accepted = await api(`/api/requests/${id}/accept`, { token: op, method: 'POST' });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.request.status, 'accepted');

  const started = await api(`/api/requests/${id}/start`, { token: op, method: 'POST' });
  assert.equal(started.status, 200);
  assert.equal(started.body.request.status, 'in_progress');
  const sessionId = started.body.request.session_id;
  assert.ok(sessionId);

  const progress = await api(`/api/sessions/${sessionId}/progress`, { token: op, method: 'PATCH', body: { delivered_kwh: 5, current_power_kw: 11 } });
  assert.equal(progress.status, 200);
  assert.equal(progress.body.delivered_kwh, 5);
  assert.equal(progress.body.estimated_cost, 1.5);
  const decrease = await api(`/api/sessions/${sessionId}/progress`, { token: op, method: 'PATCH', body: { delivered_kwh: 4 } });
  assert.equal(decrease.status, 409);
  const tooMuch = await api(`/api/sessions/${sessionId}/progress`, { token: op, method: 'PATCH', body: { delivered_kwh: 9 } });
  assert.equal(tooMuch.status, 400);

  // клиентът вижда своята сесия, другият клиент – не
  assert.equal((await api(`/api/sessions/${sessionId}`, { token: users.clientA.token })).status, 200);
  assert.equal((await api(`/api/sessions/${sessionId}`, { token: users.clientB.token })).status, 404);

  const done = await api(`/api/sessions/${sessionId}/complete`, { token: op, method: 'POST' });
  assert.equal(done.status, 200);
  assert.equal(done.body.session.status, 'completed');
  assert.equal(done.body.session.request_status, 'completed');
  assert.equal((await api(`/api/sessions/${sessionId}/complete`, { token: op, method: 'POST' })).status, 409);

  const point = (await pool.query('SELECT status FROM charge_points WHERE id=$1', [points.life])).rows[0];
  assert.equal(point.status, 'available', 'точката се освобождава след приключване');

  const history = await api(`/api/requests/${id}/history`, { token: users.clientA.token });
  assert.deepEqual(history.body.map((h) => h.to_status), ['submitted', 'accepted', 'in_progress', 'completed']);

  const report = await api(`/api/reports/summary?charge_point_id=${points.life}`, { token: op });
  assert.equal(report.status, 200);
  assert.equal(report.body.sessions_count, 1);
  assert.equal(report.body.total_energy_kwh, 5);
  assert.equal(report.body.estimated_cost, 1.5);
  assert.equal(report.body.completed_sessions, 1);
  assert.equal(report.body.fulfilled_requests, 0, '5 от 8 kWh → не е напълно изпълнена');
  assert.equal((await api('/api/reports/summary', { token: users.clientA.token })).status, 403);
});

test('FR-16 / CF-17: частично изпълнима заявка изисква потвърждение и създава предупреждение', async () => {
  const created = await createRequest(users.clientB.token, {
    charge_point_id: points.partial, energy_kwh: 40, start_at: inHours(30), deadline_at: inHours(31),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.expected.feasibility, 'partial');
  assert.ok(created.body.expected.shortfall_kwh >= 29);
  assert.ok(created.body.warnings.length >= 1);
  const id = created.body.request.id;

  const noConfirm = await api(`/api/requests/${id}/accept`, { token: users.operator.token, method: 'POST' });
  assert.equal(noConfirm.status, 409);
  assert.equal(noConfirm.body.code, 'PARTIAL_REQUIRES_CONFIRMATION');
  const confirmed = await api(`/api/requests/${id}/accept`, { token: users.operator.token, method: 'POST', body: { accept_partial: true } });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.request.partial_accepted, true);

  const opAlerts = await api('/api/alerts?unread=true', { token: users.operator.token });
  const alert = opAlerts.body.find((a) => a.request_id === id && a.code === 'REQUEST_PARTIAL');
  assert.ok(alert, 'има предупреждение REQUEST_PARTIAL');
  assert.equal(opAlerts.body.filter((a) => a.request_id === id && a.code === 'REQUEST_PARTIAL').length, 1, 'без дубликати');

  const clientAlerts = await api('/api/alerts', { token: users.clientB.token });
  assert.ok(clientAlerts.body.some((a) => a.id === alert.id));
  const otherClient = await api('/api/alerts', { token: users.clientA.token });
  assert.ok(!otherClient.body.some((a) => a.id === alert.id));

  assert.equal((await api(`/api/alerts/${alert.id}/read`, { token: users.clientB.token, method: 'POST' })).status, 403);
  assert.equal((await api(`/api/alerts/${alert.id}/read`, { token: users.operator.token, method: 'POST' })).status, 204);
});

test('CF-17: прекъсната сесия и външно OCPP предупреждение', async () => {
  const created = await createRequest(users.clientA.token, { charge_point_id: points.intr, energy_kwh: 4, deadline_at: inHours(2) });
  const id = created.body.request.id;
  const op = users.operator.token;
  await api(`/api/requests/${id}/accept`, { token: op, method: 'POST', body: { accept_partial: true } });
  const started = await api(`/api/requests/${id}/start`, { token: op, method: 'POST' });
  const sessionId = started.body.request.session_id;
  const interrupted = await api(`/api/sessions/${sessionId}/interrupt`, { token: op, method: 'POST', body: { reason: 'Симулиран отказ' } });
  assert.equal(interrupted.status, 200);
  assert.equal(interrupted.body.session.status, 'interrupted');
  const alerts = await api('/api/alerts', { token: op });
  assert.ok(alerts.body.some((a) => a.code === 'SESSION_INTERRUPTED' && a.session_id === sessionId));

  const ocpp = await api('/api/alerts', { token: op, method: 'POST', body: { code: 'OCPP_TIMEOUT', charge_point_id: points.intr, message: 'SetChargingProfile timeout' } });
  assert.equal(ocpp.status, 201);
  assert.equal(ocpp.body.severity, 'warning');
  assert.equal((await api('/api/alerts', { token: op, method: 'POST', body: { code: 'NOPE' } })).status, 400);
  assert.equal((await api('/api/alerts', { token: users.clientA.token, method: 'POST', body: { code: 'CUSTOM' } })).status, 403);
});

test('CF-09: текущият план спазва общия лимит във всеки интервал', async () => {
  const site = (await api('/api/site')).body;
  const res = await api('/api/plans/current', { token: users.operator.token });
  assert.equal(res.status, 200);
  assert.ok(res.body.plan);
  for (const slot of res.body.plan.slots) assert.ok(slot.total_kw <= site.available_for_ev_kw + 0.001, JSON.stringify(slot));
  assert.equal((await api('/api/plans/current', { token: users.clientA.token })).status, 403);
});

test('CF-09: план от engine, който нарушава лимитите, се отхвърля и създава предупреждение', async () => {
  setPlanningEngine({
    name: 'broken-engine',
    plan: (snapshot) => ({
      allocations: snapshot.requests.slice(0, 1).map((r) => ({
        request_id: r.id, charge_point_id: r.charge_point_id, slot_start: new Date(Math.floor(Date.parse(snapshot.now) / 900000) * 900000).toISOString(), power_kw: 999,
      })),
      requests: [],
    }),
  });
  try {
    const before = (await api('/api/plans/current', { token: users.operator.token })).body.plan.version;
    const res = await api('/api/plans/recompute', { token: users.operator.token, method: 'POST' });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'PLANNER_INVALID_PLAN');
    const after = (await api('/api/plans/current', { token: users.operator.token })).body.plan.version;
    assert.equal(after, before, 'невалиден план не се записва');
    const alerts = await api('/api/alerts?unread=true', { token: users.operator.token });
    assert.ok(alerts.body.some((a) => a.code === 'PLANNER_INVALID_PLAN'));
  } finally {
    setPlanningEngine(null);
  }
  const ok = await api('/api/plans/recompute', { token: users.operator.token, method: 'POST' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.plan.engine, 'baseline-edf-v1');
});

test('CF-17: дневник на събитията – заявки, статуси, план, колонки', async () => {
  const op = users.operator.token;
  const created = await createRequest(users.clientA.token, { charge_point_id: points.p1, energy_kwh: 2, start_at: inHours(40), deadline_at: inHours(41) });
  assert.equal(created.status, 201);
  const id = created.body.request.id;
  await api(`/api/requests/${id}/reject`, { token: op, method: 'POST', body: { reason: 'тест' } });

  const events = await api(`/api/events?request_id=${id}`, { token: op });
  assert.equal(events.status, 200);
  const types = events.body.map((e) => e.event_type);
  assert.ok(types.includes('REQUEST_CREATED'));
  const change = events.body.find((e) => e.event_type === 'REQUEST_STATUS_CHANGED');
  assert.deepEqual([change.payload.from, change.payload.to], ['submitted', 'rejected']);
  assert.equal(change.actor_name, 'Test operator');

  const plans = await api('/api/events?type=PLAN_RECOMPUTED&limit=1', { token: op });
  assert.equal(plans.body[0].event_type, 'PLAN_RECOMPUTED');
  assert.ok(Number.isInteger(plans.body[0].payload.version));

  // Тригерът записва промяна на колонка, направена от модула на Маско
  const changed = await api(`/api/charge-points/${points.broken}/status`, { token: op, method: 'PATCH', body: { status: 'offline' } });
  assert.equal(changed.status, 200);
  const pointEvents = await api(`/api/events?charge_point_id=${points.broken}&type=POINT_STATUS_CHANGED`, { token: op });
  assert.deepEqual([pointEvents.body[0].payload.from, pointEvents.body[0].payload.to], ['faulted', 'offline']);

  assert.equal((await api('/api/events', { token: users.clientA.token })).status, 403);
  assert.equal((await api('/api/events?type=NOPE', { token: op })).status, 400);
});

test('CF-18: отчетът съдържа статистика за мощността', async () => {
  const report = await api('/api/reports/summary', { token: users.operator.token });
  assert.equal(report.status, 200);
  const p = report.body.power;
  assert.ok(p);
  assert.ok(p.planned_peak_kw <= p.site_limit_kw + 0.001, 'пиковата планирана мощност не минава лимита');
  assert.ok(Array.isArray(p.by_point));
  for (const point of p.by_point) assert.ok(point.peak_kw <= 11 + 0.001);
});
