// CF-17: мониторинг и предупреждения (FR-43…FR-45)
const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { ALERT_CODES, raiseAlert } = require('../services/alertService');
const { isStaff } = require('../services/requestService');

const router = express.Router();
router.use(authenticate);

function formatAlert(row) {
  return {
    id: row.id,
    code: row.code,
    severity: row.severity,
    message: row.message,
    request_id: row.request_id,
    session_id: row.session_id,
    charge_point_id: row.charge_point_id,
    charge_point_code: row.charge_point_code || null,
    source: row.source,
    created_at: row.created_at,
    read_at: row.read_at,
    read_by_name: row.read_by_name || null,
  };
}

// GET /api/alerts?unread=true&limit=50 – клиентът вижда само предупреждения за своите заявки
router.get('/', async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    if (!isStaff(req.user)) {
      params.push(req.user.id);
      where.push(`r.client_id = $${params.length}`);
    }
    if (req.query.unread === 'true') where.push('a.read_at IS NULL');
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    params.push(limit);
    const result = await pool.query(
      `SELECT a.*, cp.code AS charge_point_code, u.name AS read_by_name
       FROM alerts a
       LEFT JOIN charging_requests r ON r.id = a.request_id
       LEFT JOIN charge_points cp ON cp.id = a.charge_point_id
       LEFT JOIN users u ON u.id = a.read_by
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY a.created_at DESC, a.id DESC LIMIT $${params.length}`,
      params
    );
    res.json(result.rows.map(formatAlert));
  } catch (err) {
    next(err);
  }
});

// GET /api/alerts/summary – брой непрочетени по сериозност (за Dashboard)
router.get('/summary', authorize('operator', 'tech_admin'), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT severity, COUNT(*)::int AS count FROM alerts WHERE read_at IS NULL GROUP BY severity`
    );
    const counts = { info: 0, warning: 0, critical: 0 };
    for (const row of result.rows) counts[row.severity] = row.count;
    res.json({ unread: counts.info + counts.warning + counts.critical, ...counts });
  } catch (err) {
    next(err);
  }
});

// POST /api/alerts – за OCPP gateway / симулатора (Студент 4) и ръчни бележки на оператора
router.post('/', authorize('operator', 'tech_admin'), async (req, res, next) => {
  const { code, message, severity, request_id, session_id, charge_point_id, dedupe_key } = req.body || {};
  if (!ALERT_CODES[code]) {
    return res.status(400).json({ error: 'Непознат код на предупреждение.', code: 'VALIDATION_ERROR', details: { allowed: Object.keys(ALERT_CODES) } });
  }
  if (severity !== undefined && !['info', 'warning', 'critical'].includes(severity)) {
    return res.status(400).json({ error: 'Невалидна сериозност.', code: 'VALIDATION_ERROR' });
  }
  if (message !== undefined && (typeof message !== 'string' || message.length > 500)) {
    return res.status(400).json({ error: 'Съобщението трябва да е текст до 500 символа.', code: 'VALIDATION_ERROR' });
  }
  try {
    const alert = await raiseAlert({
      code, message, severity, request_id, session_id, charge_point_id,
      dedupe_key: typeof dedupe_key === 'string' ? dedupe_key.slice(0, 150) : null,
      source: 'api',
    });
    if (!alert) return res.status(200).json({ duplicate: true });
    return res.status(201).json(formatAlert(alert));
  } catch (err) {
    if (err.code === '23503') return res.status(400).json({ error: 'Посоченият обект не съществува.', code: 'VALIDATION_ERROR' });
    return next(err);
  }
});

// POST /api/alerts/:id/read – отбелязване като прегледано (FR-45)
router.post('/:id/read', authorize('operator', 'tech_admin'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Невалидно ID.' });
    const result = await pool.query(
      'UPDATE alerts SET read_at = COALESCE(read_at, NOW()), read_by = COALESCE(read_by, $2) WHERE id = $1 RETURNING id',
      [id, req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Предупреждението не е намерено.' });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
