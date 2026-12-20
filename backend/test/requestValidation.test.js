// CF-08: валидиране на срокове и енергия
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateNewRequest, maxDeliverableKwh } = require('../services/requestValidation');

const now = new Date('2026-12-20T10:00:00Z');
const iso = (h) => new Date(now.getTime() + h * 3600000).toISOString();

test('валидна заявка; start_at по подразбиране е „сега“', () => {
  const { value, errors } = validateNewRequest({ energy_kwh: '20', deadline_at: iso(4) }, now);
  assert.equal(errors, undefined);
  assert.equal(value.energy_kwh, 20);
  assert.equal(value.start_at.toISOString(), now.toISOString());
  assert.equal(value.charge_point_id, null);
});

test('отказва невалидна енергия', () => {
  for (const energy_kwh of [0, -5, 'abc', '', null, true, 151]) {
    const { errors } = validateNewRequest({ energy_kwh, deadline_at: iso(4) }, now);
    assert.ok(errors && errors.energy_kwh, `energy=${energy_kwh}`);
  }
});

test('отказва невалидни срокове', () => {
  assert.ok(validateNewRequest({ energy_kwh: 10 }, now).errors.deadline_at);
  assert.ok(validateNewRequest({ energy_kwh: 10, deadline_at: 'утре' }, now).errors.deadline_at);
  assert.ok(validateNewRequest({ energy_kwh: 10, start_at: iso(3), deadline_at: iso(2) }, now).errors.deadline_at);
  assert.ok(validateNewRequest({ energy_kwh: 10, start_at: iso(-2), deadline_at: iso(2) }, now).errors.start_at);
  assert.ok(validateNewRequest({ energy_kwh: 10, start_at: iso(1), deadline_at: iso(80) }, now).errors.deadline_at);
  assert.ok(validateNewRequest({ energy_kwh: 10, start_at: iso(24 * 15), deadline_at: iso(24 * 15 + 2) }, now).errors.start_at);
});

test('отказва невалидна точка', () => {
  assert.ok(validateNewRequest({ energy_kwh: 10, deadline_at: iso(2), charge_point_id: 'x' }, now).errors.charge_point_id);
  assert.ok(validateNewRequest({ energy_kwh: 10, deadline_at: iso(2), charge_point_id: -1 }, now).errors.charge_point_id);
});

test('физически максимум на точка: 11 kW × 2 h = 22 kWh', () => {
  assert.equal(maxDeliverableKwh(11, new Date(iso(0)), new Date(iso(2))), 22);
  assert.equal(maxDeliverableKwh(7.4, new Date(iso(0)), new Date(iso(0.5))), 3.7);
});
