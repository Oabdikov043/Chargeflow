// CF-08: валидиране на входа на нова заявка (FR-13, FR-14, NFR-08).
// Чиста функция – връща {value} или {errors}; route-ът превръща грешките в HTTP 400.

const LIMITS = Object.freeze({
  MAX_ENERGY_KWH: 150, // демонстрационен таван за AC автомобил
  MAX_WINDOW_HOURS: 72, // максимален прозорец start → deadline
  MAX_START_AHEAD_DAYS: 14, // колко напред може да се резервира
  PAST_TOLERANCE_MS: 5 * 60 * 1000, // толеранс за разминаване на часовниците
});

function parseDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function isNumeric(value) {
  if (value === undefined || value === null || value === '' || typeof value === 'boolean') return false;
  return Number.isFinite(Number(value));
}

/**
 * @param {object} body  {energy_kwh, deadline_at, start_at?, charge_point_id?, note?}
 * @param {Date} now
 * @returns {{value?: object, errors?: object}}
 */
function validateNewRequest(body, now = new Date()) {
  const errors = {};
  const input = body || {};

  if (!isNumeric(input.energy_kwh) || Number(input.energy_kwh) <= 0) {
    errors.energy_kwh = 'Необходимата енергия трябва да е положително число (kWh).';
  } else if (Number(input.energy_kwh) > LIMITS.MAX_ENERGY_KWH) {
    errors.energy_kwh = `Необходимата енергия не може да надвишава ${LIMITS.MAX_ENERGY_KWH} kWh.`;
  }

  // start_at е по избор – по подразбиране „сега“
  const startAt = input.start_at === undefined || input.start_at === null || input.start_at === ''
    ? new Date(now.getTime())
    : parseDate(input.start_at);
  const deadlineAt = parseDate(input.deadline_at);

  if (!startAt) {
    errors.start_at = 'Невалиден начален момент.';
  } else if (startAt.getTime() < now.getTime() - LIMITS.PAST_TOLERANCE_MS) {
    errors.start_at = 'Началният момент не може да е в миналото.';
  } else if (startAt.getTime() > now.getTime() + LIMITS.MAX_START_AHEAD_DAYS * 86400000) {
    errors.start_at = `Може да се резервира най-много ${LIMITS.MAX_START_AHEAD_DAYS} дни напред.`;
  }

  if (!deadlineAt) {
    errors.deadline_at = 'Крайният срок е задължителен и трябва да е валидна дата.';
  } else if (startAt && deadlineAt.getTime() <= startAt.getTime()) {
    errors.deadline_at = 'Крайният срок трябва да е след началния момент.';
  } else if (deadlineAt.getTime() <= now.getTime()) {
    errors.deadline_at = 'Крайният срок трябва да е в бъдещето.';
  } else if (startAt && deadlineAt.getTime() - startAt.getTime() > LIMITS.MAX_WINDOW_HOURS * 3600000) {
    errors.deadline_at = `Интервалът не може да е по-дълъг от ${LIMITS.MAX_WINDOW_HOURS} часа.`;
  }

  let chargePointId = null;
  if (input.charge_point_id !== undefined && input.charge_point_id !== null && input.charge_point_id !== '') {
    const id = Number(input.charge_point_id);
    if (!Number.isInteger(id) || id <= 0) errors.charge_point_id = 'Невалидна зарядна точка.';
    else chargePointId = id;
  }

  let note = null;
  if (input.note !== undefined && input.note !== null) {
    if (typeof input.note !== 'string' || input.note.length > 255) errors.note = 'Бележката трябва да е текст до 255 символа.';
    else note = input.note.trim() || null;
  }

  if (Object.keys(errors).length) return { errors };

  return {
    value: {
      energy_kwh: Number(Number(input.energy_kwh).toFixed(3)),
      start_at: startAt,
      deadline_at: deadlineAt,
      charge_point_id: chargePointId,
      note,
    },
  };
}

/**
 * Физическа горна граница: колко kWh точката може да даде в прозореца,
 * ако работи само за тази заявка с пълния си индивидуален лимит.
 * (Общият лимит на обекта се отчита от Planner-а.)
 */
function maxDeliverableKwh(pointLimitKw, startAt, deadlineAt) {
  const hours = Math.max(0, (deadlineAt.getTime() - startAt.getTime()) / 3600000);
  return Number((Math.max(0, pointLimitKw) * hours).toFixed(3));
}

module.exports = { LIMITS, validateNewRequest, maxDeliverableKwh };
