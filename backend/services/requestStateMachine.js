// CF-07: модел на състоянията на заявка (FR-18) и допустимите преходи.
// Чист модул без база данни – тества се самостоятелно (test/requestStateMachine.test.js).

const STATUSES = Object.freeze([
  'submitted', // подадена
  'accepted', // приета
  'in_progress', // в изпълнение
  'completed', // приключена
  'rejected', // отказана
  'interrupted', // прекъсната
  'cancelled', // отменена от клиента/оператора (FR-19)
]);

// Активните статуси държат зарядната точка резервирана (виж exclusion constraint в SQL).
const ACTIVE_STATUSES = Object.freeze(['submitted', 'accepted', 'in_progress']);

// Крайни статуси: от тях няма преход. Нов опит = нова заявка (архитектура 4.1.1).
const TERMINAL_STATUSES = Object.freeze(['completed', 'rejected', 'interrupted', 'cancelled']);

const TRANSITIONS = Object.freeze({
  submitted: ['accepted', 'rejected', 'cancelled'],
  accepted: ['in_progress', 'cancelled', 'rejected'],
  in_progress: ['completed', 'interrupted'],
  completed: [],
  rejected: [],
  interrupted: [],
  cancelled: [],
});

// Кой може да изпълни прехода. Клиентът може само да отмени СОБСТВЕНА заявка
// (собствеността се проверява в route-а).
const TRANSITION_ROLES = Object.freeze({
  accepted: ['operator', 'tech_admin'],
  rejected: ['operator', 'tech_admin'],
  in_progress: ['operator', 'tech_admin'],
  completed: ['operator', 'tech_admin'],
  interrupted: ['operator', 'tech_admin'],
  cancelled: ['client', 'operator', 'tech_admin'],
});

function isValidStatus(status) {
  return STATUSES.includes(status);
}

function canTransition(from, to) {
  return Boolean(TRANSITIONS[from]) && TRANSITIONS[from].includes(to);
}

function roleCanTransition(role, to) {
  return (TRANSITION_ROLES[to] || []).includes(role);
}

class TransitionError extends Error {
  constructor(from, to) {
    super(`Недопустим преход от „${from}“ към „${to}“.`);
    this.code = 'INVALID_TRANSITION';
    this.status = 409;
    this.details = { from, to, allowed: TRANSITIONS[from] || [] };
  }
}

// Хвърля TransitionError (→ HTTP 409), ако преходът не е разрешен.
function assertTransition(from, to) {
  if (!canTransition(from, to)) throw new TransitionError(from, to);
}

module.exports = {
  STATUSES,
  ACTIVE_STATUSES,
  TERMINAL_STATUSES,
  TRANSITIONS,
  TRANSITION_ROLES,
  isValidStatus,
  canTransition,
  roleCanTransition,
  assertTransition,
  TransitionError,
};
