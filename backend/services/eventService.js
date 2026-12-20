// CF-17: запис в дневника на събитията (NFR-07: време, вид, засегнат идентификатор).
const pool = require('../config/db');

const EVENT_TYPES = Object.freeze([
  'REQUEST_CREATED',
  'REQUEST_STATUS_CHANGED',
  'SESSION_PROGRESS',
  'PLAN_RECOMPUTED',
  'PLAN_REJECTED',
  'ALERT_RAISED',
  'POINT_STATUS_CHANGED', // от тригер в базата
  'POINT_LIMIT_CHANGED', // от тригер в базата
]);

/**
 * @param {object} event {event_type, request_id?, session_id?, charge_point_id?, actor_id?, payload?}
 * @param {object} [db] pg client в транзакция или pool – събитието се записва в същата транзакция
 */
async function logEvent(event, db = pool) {
  await db.query(
    `INSERT INTO events (event_type, request_id, session_id, charge_point_id, actor_id, payload)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      event.event_type,
      event.request_id || null,
      event.session_id || null,
      event.charge_point_id || null,
      event.actor_id || null,
      JSON.stringify(event.payload || {}),
    ]
  );
}

module.exports = { EVENT_TYPES, logEvent };
