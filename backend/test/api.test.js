const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const pool = require('../config/db');

let server;
let baseUrl;

async function api(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const body = await response.json();
  return { response, body };
}

test.before(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-that-is-at-least-32-characters';
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('health endpoint responds', async () => {
  const { response, body } = await api('/api/health');
  assert.equal(response.status, 200);
  assert.equal(body.status, 'ok');
});

test('register rejects invalid email and short password', async () => {
  const invalidEmail = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test', email: 'invalid', password: 'TestPassword123!' }),
  });
  assert.equal(invalidEmail.response.status, 400);

  const shortPassword = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test', email: 'valid@example.com', password: '123' }),
  });
  assert.equal(shortPassword.response.status, 400);
});

test('register, login, me and client power authorization work', async () => {
  const email = `test-${Date.now()}-${process.pid}@example.com`;
  const password = 'TestPassword123!';

  const registered = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email, password }),
  });
  assert.equal(registered.response.status, 201);
  assert.equal(registered.body.user.role, 'client');

  const loggedIn = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loggedIn.response.status, 200);
  assert.ok(loggedIn.body.token);

  const me = await api('/api/auth/me', {
    headers: { Authorization: `Bearer ${loggedIn.body.token}` },
  });
  assert.equal(me.response.status, 200);
  assert.equal(me.body.email, email);

  const power = await api('/api/power/summary', {
    headers: { Authorization: `Bearer ${loggedIn.body.token}` },
  });
  assert.equal(power.response.status, 403);
});
