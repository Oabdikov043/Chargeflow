// CF-07: модел на състоянията и преходите
const test = require('node:test');
const assert = require('node:assert/strict');
const sm = require('../services/requestStateMachine');

test('допустимите преходи следват FR-18', () => {
  assert.ok(sm.canTransition('submitted', 'accepted'));
  assert.ok(sm.canTransition('submitted', 'rejected'));
  assert.ok(sm.canTransition('submitted', 'cancelled'));
  assert.ok(sm.canTransition('accepted', 'in_progress'));
  assert.ok(sm.canTransition('in_progress', 'completed'));
  assert.ok(sm.canTransition('in_progress', 'interrupted'));
});

test('недопустими преходи хвърлят грешка с HTTP 409', () => {
  const invalid = [
    ['submitted', 'in_progress'],
    ['submitted', 'completed'],
    ['accepted', 'completed'],
    ['in_progress', 'cancelled'],
    ['completed', 'in_progress'],
    ['rejected', 'accepted'],
    ['interrupted', 'in_progress'],
    ['cancelled', 'submitted'],
  ];
  for (const [from, to] of invalid) {
    assert.equal(sm.canTransition(from, to), false, `${from} -> ${to}`);
    assert.throws(() => sm.assertTransition(from, to), (err) => err.status === 409 && err.code === 'INVALID_TRANSITION');
  }
});

test('крайните статуси нямат изходящи преходи', () => {
  for (const status of sm.TERMINAL_STATUSES) assert.deepEqual(sm.TRANSITIONS[status], []);
  for (const status of sm.STATUSES) assert.ok(Array.isArray(sm.TRANSITIONS[status]), status);
});

test('ролите: клиент може само да отменя', () => {
  assert.ok(sm.roleCanTransition('client', 'cancelled'));
  for (const to of ['accepted', 'rejected', 'in_progress', 'completed', 'interrupted']) {
    assert.equal(sm.roleCanTransition('client', to), false, to);
    assert.ok(sm.roleCanTransition('operator', to), to);
  }
});
