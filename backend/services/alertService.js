// CF-17: създаване на предупреждения (FR-43…FR-45, NFR-07).
// Използва се от planningService, route-овете за сесии и от външни модули
// (OCPP gateway, симулатор) чрез POST /api/alerts.

const pool = require('../config/db');
const { logEvent } = require('./eventService');

const ALERT_CODES = Object.freeze({
  REQUEST_INFEASIBLE: { severity: 'critical', text: 'Заявката не може да бъде изпълнена до крайния срок.' },
  REQUEST_PARTIAL: { severity: 'warning', text: 'Заявката е частично изпълнима.' },
  POINT_UNAVAILABLE: { severity: 'critical', text: 'Зарядната точка е неизправна или недостъпна.' },
  SESSION_INTERRUPTED: { severity: 'warning', text: 'Сесията е прекъсната.' },
  PLANNER_INVALID_PLAN: { severity: 'critical', text: 'Планът нарушава ограниченията и не е приложен.' },
  PLANNER_ERROR: { severity: 'critical', text: 'Грешка при преизчисляване на плана.' },
  OCPP_DISCONNECTED: { severity: 'critical', text: 'Връзката с OCPP симулатора е прекъсната.' },
  OCPP_PROFILE_REJECTED: { severity: 'warning', text: 'SetChargingProfile е отхвърлен.' },
  OCPP_TIMEOUT: { severity: 'warning', text: 'Няма отговор на OCPP команда.' },
  CUSTOM: { severity: 'info', text: 'Системно съобщение.' },
});

/**
 * Създава предупреждение. При dedupe_key и вече отворено (непрочетено)
 * предупреждение със същия ключ не се създава дубликат – връща null.
 * @param {object} alert {code, message?, severity?, request_id?, session_id?, charge_point_id?, source?, dedupe_key?}
 * @param {object} [db] pg client в транзакция или pool
 */
async function raiseAlert(alert, db = pool) {
  const def = ALERT_CODES[alert.code] || ALERT_CODES.CUSTOM;
  const result = await db.query(
    `INSERT INTO alerts (code, severity, message, request_id, session_id, charge_point_id, source, dedupe_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (dedupe_key) WHERE read_at IS NULL AND dedupe_key IS NOT NULL DO NOTHING
     RETURNING *`,
    [
      alert.code,
      alert.severity || def.severity,
      String(alert.message || def.text).slice(0, 500),
      alert.request_id || null,
      alert.session_id || null,
      alert.charge_point_id || null,
      alert.source || 'system',
      alert.dedupe_key || null,
    ]
  );
  const created = result.rows[0] || null;
  if (created) {
    await logEvent({
      event_type: 'ALERT_RAISED',
      request_id: created.request_id,
      session_id: created.session_id,
      charge_point_id: created.charge_point_id,
      payload: { alert_id: created.id, code: created.code, severity: created.severity },
    }, db);
  }
  return created;
}

module.exports = { ALERT_CODES, raiseAlert };
