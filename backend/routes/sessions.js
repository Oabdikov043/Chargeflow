// CF-09: жизнен цикъл на сесиите (in_progress → completed / interrupted) и напредък.
const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { transitionRequest, sendKnownError, isStaff } = require('../services/requestService');
const { recomputeSafely } = require('../services/planningService');
const { raiseAlert } = require('../services/alertService');
const { energyCost } = require('../services/energy');
const { logEvent } = require('../services/eventService');

const router = express.Router();
router.use(authenticate);

const SESSION_SELECT = `
  SELECT s.*, r.client_id, r.energy_kwh AS target_kwh, r.deadline_at, r.status AS request_status,
         r.expected_kwh, r.shortfall_kwh, r.feasibility,
         cp.code AS charge_point_code
  FROM charging_sessions s
  JOIN charging_requests r ON r.id = s.request_id
  JOIN charge_points cp ON cp.id = s.charge_point_id`;

function formatSession(row) {
  const delivered = Number(row.delivered_kwh);
  const tariff = Number(row.tariff_per_kwh);
  return {
    id: row.id,
    request_id: row.request_id,
    client_id: row.client_id,
    charge_point_id: row.charge_point_id,
    charge_point_code: row.charge_point_code,
    status: row.status,
    request_status: row.request_status,
    target_kwh: Number(row.target_kwh),
    delivered_kwh: delivered,
    current_power_kw: Number(row.current_power_kw),
    expected_kwh: row.expected_kwh === null ? null : Number(row.expected_kwh),
    shortfall_kwh: row.shortfall_kwh === null ? null : Number(row.shortfall_kwh),
    feasibility: row.feasibility,
    tariff_per_kwh: tariff,
    estimated_cost: energyCost(delivered, tariff),
    started_at: row.started_at,
    ended_at: row.ended_at,
    deadline_at: row.deadline_at,
  };
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// GET /api/sessions?status=active
router.get('/', async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    if (!isStaff(req.user)) {
      params.push(req.user.id);
      where.push(`r.client_id = $${params.length}`);
    }
    if (req.query.status) {
      params.push(String(req.query.status).split(','));
      where.push(`s.status = ANY($${params.length})`);
    }
    const result = await pool.query(
      `${SESSION_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.started_at DESC LIMIT 200`,
      params
    );
    res.json(result.rows.map(formatSession));
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Невалидно ID на сесия.' });
    const row = (await pool.query(`${SESSION_SELECT} WHERE s.id = $1`, [id])).rows[0];
    if (!row || (!isStaff(req.user) && row.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Сесията не е намерена.', code: 'NOT_FOUND' });
    }
    return res.json(formatSession(row));
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/sessions/:id/progress {delivered_kwh, current_power_kw?}
// Входна точка за симулатора (Студент 4). Енергията само нараства (без двойно отчитане).
router.patch('/:id/progress', authorize('operator', 'tech_admin'), async (req, res, next) => {
  const id = parseId(req.params.id);
  const delivered = Number(req.body?.delivered_kwh);
  const hasPower = req.body?.current_power_kw !== undefined;
  const power = Number(req.body?.current_power_kw);
  if (!id) return res.status(400).json({ error: 'Невалидно ID на сесия.' });
  if (!Number.isFinite(delivered) || delivered < 0 || (hasPower && (!Number.isFinite(power) || power < 0))) {
    return res.status(400).json({ error: 'delivered_kwh и current_power_kw трябва да са неотрицателни числа.', code: 'VALIDATION_ERROR' });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const row = (await client.query(
      `SELECT s.*, r.energy_kwh, cp.max_power_kw, cp.current_limit_kw FROM charging_sessions s
       JOIN charging_requests r ON r.id = s.request_id
       JOIN charge_points cp ON cp.id = s.charge_point_id
       WHERE s.id = $1 FOR UPDATE OF s`, [id]
    )).rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Сесията не е намерена.', code: 'NOT_FOUND' });
    }
    if (row.status !== 'active') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Сесията не е активна.', code: 'SESSION_NOT_ACTIVE' });
    }
    if (delivered < Number(row.delivered_kwh)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Доставената енергия не може да намалява.', code: 'ENERGY_DECREASE' });
    }
    if (delivered > Number(row.energy_kwh) + 0.001) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Доставената енергия надвишава заявената.', code: 'VALIDATION_ERROR' });
    }
    const pointLimit = Math.min(Number(row.max_power_kw), Number(row.current_limit_kw));
    if (hasPower && power > pointLimit + 0.001) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Мощността надвишава лимита на точката (${pointLimit} kW).`, code: 'VALIDATION_ERROR' });
    }
    await client.query(
      `UPDATE charging_sessions SET delivered_kwh=$1, current_power_kw=COALESCE($2, current_power_kw), updated_at=NOW() WHERE id=$3`,
      [delivered, hasPower ? power : null, id]
    );
    await logEvent({
      event_type: 'SESSION_PROGRESS',
      session_id: id,
      request_id: row.request_id,
      charge_point_id: row.charge_point_id,
      actor_id: req.user.id,
      payload: { delivered_kwh: delivered, power_kw: hasPower ? power : null },
    }, client);
    await client.query('COMMIT');
    const updated = (await pool.query(`${SESSION_SELECT} WHERE s.id = $1`, [id])).rows[0];
    return res.json(formatSession(updated));
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('Rollback failed:', rollbackError); }
    }
    return next(err);
  } finally {
    if (client) client.release();
  }
});

// Общо приключване на сесия: completed или interrupted (FR-19 – освобождава точката, преизчислява)
function finishSession(target) {
  return async (req, res, next) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Невалидно ID на сесия.' });
    const reason = req.body?.reason || (target === 'completed' ? 'Сесията приключи' : 'Сесията е прекъсната');
    let client;
    let session;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      session = (await client.query('SELECT * FROM charging_sessions WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!session) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Сесията не е намерена.', code: 'NOT_FOUND' });
      }
      // Преходът на заявката (in_progress → completed/interrupted) хвърля 409, ако е недопустим
      await transitionRequest(client, session.request_id, target, req.user.id, reason);
      await client.query(
        `UPDATE charging_sessions SET status=$1, ended_at=NOW(), current_power_kw=0, updated_at=NOW() WHERE id=$2`,
        [target, id]
      );
      // Точката се освобождава само ако е била „charging“ (не презаписваме faulted/offline)
      await client.query(
        "UPDATE charge_points SET status='available', updated_at=NOW() WHERE id=$1 AND status='charging'",
        [session.charge_point_id]
      );
      if (target === 'interrupted') {
        await raiseAlert({
          code: 'SESSION_INTERRUPTED',
          session_id: id,
          request_id: session.request_id,
          charge_point_id: session.charge_point_id,
          message: `Сесия #${id} (заявка #${session.request_id}) е прекъсната: ${String(reason).slice(0, 200)}`,
          source: 'sessions',
        }, client);
      }
      await client.query('COMMIT');
    } catch (err) {
      if (client) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('Rollback failed:', rollbackError); }
      }
      if (sendKnownError(res, err)) return undefined;
      return next(err);
    } finally {
      if (client) client.release();
    }

    try {
      const replan = await recomputeSafely({ trigger: `session_${target}`, actorId: req.user.id });
      const row = (await pool.query(`${SESSION_SELECT} WHERE s.id = $1`, [id])).rows[0];
      return res.json({ session: formatSession(row), plan: replan.ok ? replan.plan : null, replan_ok: replan.ok });
    } catch (err) {
      return next(err);
    }
  };
}

router.post('/:id/complete', authorize('operator', 'tech_admin'), finishSession('completed'));
router.post('/:id/interrupt', authorize('operator', 'tech_admin'), finishSession('interrupted'));

module.exports = router;
