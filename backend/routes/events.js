// CF-17: история на мониторинга – дневник на събитията
const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { EVENT_TYPES } = require('../services/eventService');

const router = express.Router();
router.use(authenticate, authorize('operator', 'tech_admin'));

function positiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// GET /api/events/types – списък с типовете (за филтъра в UI)
router.get('/types', (req, res) => res.json(EVENT_TYPES));

// GET /api/events?type=REQUEST_CREATED,PLAN_RECOMPUTED&request_id=&charge_point_id=&session_id=&limit=50
router.get('/', async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    if (req.query.type) {
      const types = String(req.query.type).split(',').map((t) => t.trim());
      if (types.some((t) => !EVENT_TYPES.includes(t))) {
        return res.status(400).json({ error: 'Непознат тип събитие.', code: 'VALIDATION_ERROR', details: { allowed: EVENT_TYPES } });
      }
      params.push(types);
      where.push(`e.event_type = ANY($${params.length})`);
    }
    for (const field of ['request_id', 'charge_point_id', 'session_id']) {
      if (req.query[field] !== undefined) {
        const id = positiveInt(req.query[field]);
        if (!id) return res.status(400).json({ error: `Невалидно ${field}.`, code: 'VALIDATION_ERROR' });
        params.push(id);
        where.push(`e.${field} = $${params.length}`);
      }
    }
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));
    params.push(limit);
    const result = await pool.query(
      `SELECT e.id, e.event_type, e.request_id, e.session_id, e.charge_point_id, cp.code AS charge_point_code,
              e.actor_id, u.name AS actor_name, e.payload, e.created_at
       FROM events e
       LEFT JOIN charge_points cp ON cp.id = e.charge_point_id
       LEFT JOIN users u ON u.id = e.actor_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY e.created_at DESC, e.id DESC LIMIT $${params.length}`,
      params
    );
    return res.json(result.rows.map((r) => ({ ...r, id: Number(r.id) })));
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
