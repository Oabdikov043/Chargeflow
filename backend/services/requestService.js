// CF-07/CF-08: единствената точка за промяна на статус на заявка
// (RequestService.transition от архитектурата, т. 4.1.1).

const { assertTransition, ACTIVE_STATUSES } = require('./requestStateMachine');
const { logEvent } = require('./eventService');

const num = (v) => (v === null || v === undefined ? null : Number(v));

const REQUEST_SELECT = `
  SELECT r.*, cp.code AS charge_point_code, cp.status AS charge_point_status,
         u.name AS client_name, u.email AS client_email,
         s.id AS session_id, s.status AS session_status, s.delivered_kwh AS session_delivered_kwh
  FROM charging_requests r
  JOIN charge_points cp ON cp.id = r.charge_point_id
  JOIN users u ON u.id = r.client_id
  LEFT JOIN charging_sessions s ON s.request_id = r.id`;

function formatRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    client_id: row.client_id,
    client_name: row.client_name,
    client_email: row.client_email,
    charge_point_id: row.charge_point_id,
    charge_point_code: row.charge_point_code,
    charge_point_status: row.charge_point_status,
    energy_kwh: num(row.energy_kwh),
    start_at: row.start_at,
    deadline_at: row.deadline_at,
    status: row.status,
    feasibility: row.feasibility,
    expected_kwh: num(row.expected_kwh),
    shortfall_kwh: num(row.shortfall_kwh),
    plan_version: row.plan_version,
    partial_accepted: row.partial_accepted,
    note: row.note,
    session_id: row.session_id || null,
    session_status: row.session_status || null,
    delivered_kwh: num(row.session_delivered_kwh) ?? 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function isStaff(user) {
  return user.role === 'operator' || user.role === 'tech_admin';
}

async function findRequest(db, id) {
  const result = await db.query(`${REQUEST_SELECT} WHERE r.id = $1`, [id]);
  return formatRequest(result.rows[0]);
}

/**
 * Променя статуса в рамките на ПОДАДЕНАТА транзакция (client).
 * Заключва реда (FOR UPDATE), проверява прехода (409 при невалиден)
 * и записва непроменим ред в request_status_history.
 */
async function transitionRequest(client, requestId, toStatus, actorId, reason, extraSet = {}) {
  const locked = await client.query('SELECT * FROM charging_requests WHERE id = $1 FOR UPDATE', [requestId]);
  const row = locked.rows[0];
  if (!row) {
    const err = new Error('Заявката не е намерена.');
    err.status = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }
  assertTransition(row.status, toStatus);

  const columns = Object.keys(extraSet);
  const params = [toStatus, requestId, ...columns.map((c) => extraSet[c])];
  const extra = columns.map((c, i) => `, ${c}=$${i + 3}`).join('');
  await client.query(`UPDATE charging_requests SET status=$1, updated_at=NOW()${extra} WHERE id=$2`, params);
  await client.query(
    `INSERT INTO request_status_history (request_id, from_status, to_status, actor_id, reason)
     VALUES ($1,$2,$3,$4,$5)`,
    [requestId, row.status, toStatus, actorId, reason ? String(reason).slice(0, 255) : null]
  );
  await logEvent({
    event_type: 'REQUEST_STATUS_CHANGED',
    request_id: requestId,
    charge_point_id: row.charge_point_id,
    actor_id: actorId,
    payload: { from: row.status, to: toStatus, reason: reason || null },
  }, client);
  return { previous: row.status, row };
}

// Превежда известни грешки (преход, exclusion constraint) към HTTP отговор
function sendKnownError(res, err) {
  if (err.code === 'INVALID_TRANSITION') {
    res.status(409).json({ error: err.message, code: err.code, details: err.details });
    return true;
  }
  if (err.code === '23P01') {
    res.status(409).json({
      error: 'Зарядната точка вече е резервирана за припокриващ се интервал.',
      code: 'RESERVATION_CONFLICT',
    });
    return true;
  }
  if (err.status && err.code && err.status < 500) {
    res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    return true;
  }
  return false;
}

module.exports = { ACTIVE_STATUSES, REQUEST_SELECT, formatRequest, isStaff, findRequest, transitionRequest, sendKnownError };
