// CF-18: доставена енергия, изпълнени заявки, използван капацитет и ориентировъчен разход (FR-46, FR-47, AC-11)
const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { summarizeSessions, energyCost, round, powerStats } = require('../services/energy');

const router = express.Router();
router.use(authenticate);

function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) ? date : null;
}

// GET /api/reports/tariff – всеки влязъл потребител вижда тарифата
router.get('/tariff', async (req, res, next) => {
  try {
    const row = (await pool.query('SELECT * FROM tariff_settings WHERE id = 1')).rows[0];
    if (!row) return res.status(404).json({ error: 'Тарифата не е настроена.' });
    return res.json({ price_per_kwh: Number(row.price_per_kwh), currency: row.currency, updated_at: row.updated_at });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/reports/tariff {price_per_kwh} – само tech_admin. Важи за НОВИ сесии.
router.put('/tariff', authorize('tech_admin'), async (req, res, next) => {
  const price = Number(req.body?.price_per_kwh);
  if (req.body?.price_per_kwh === undefined || req.body?.price_per_kwh === '' || !Number.isFinite(price) || price < 0 || price > 10) {
    return res.status(400).json({ error: 'price_per_kwh трябва да е число между 0 и 10.', code: 'VALIDATION_ERROR' });
  }
  try {
    const row = (await pool.query(
      `INSERT INTO tariff_settings (id, price_per_kwh) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET price_per_kwh = EXCLUDED.price_per_kwh, updated_at = NOW()
       RETURNING *`,
      [price]
    )).rows[0];
    return res.json({ price_per_kwh: Number(row.price_per_kwh), currency: row.currency, updated_at: row.updated_at });
  } catch (err) {
    return next(err);
  }
});

// GET /api/reports/summary?from=2026-12-01&to=2026-12-31&charge_point_id=1
router.get('/summary', authorize('operator', 'tech_admin'), async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    if (req.query.from) {
      const from = parseDay(req.query.from);
      if (!from) return res.status(400).json({ error: 'Невалидна дата from (YYYY-MM-DD).' });
      params.push(from);
      where.push(`s.started_at >= $${params.length}`);
    }
    if (req.query.to) {
      const to = parseDay(req.query.to);
      if (!to) return res.status(400).json({ error: 'Невалидна дата to (YYYY-MM-DD).' });
      params.push(new Date(to.getTime() + 86400000)); // включително целия ден
      where.push(`s.started_at < $${params.length}`);
    }
    if (req.query.charge_point_id) {
      const pointId = Number(req.query.charge_point_id);
      if (!Number.isInteger(pointId) || pointId <= 0) return res.status(400).json({ error: 'Невалидна зарядна точка.' });
      params.push(pointId);
      where.push(`s.charge_point_id = $${params.length}`);
    }

    const rows = (await pool.query(
      `SELECT s.id, s.request_id, s.charge_point_id, cp.code AS charge_point_code, s.status,
              s.started_at, s.ended_at, s.delivered_kwh, s.tariff_per_kwh,
              r.energy_kwh AS target_kwh,
              LEAST(cp.max_power_kw, cp.current_limit_kw) AS point_limit_kw,
              EXTRACT(EPOCH FROM (COALESCE(s.ended_at, NOW()) - s.started_at)) / 3600.0 AS duration_hours
       FROM charging_sessions s
       JOIN charging_requests r ON r.id = s.request_id
       JOIN charge_points cp ON cp.id = s.charge_point_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY s.started_at ASC, s.id ASC`,
      params
    )).rows;

    const sessions = rows.map((r) => ({
      id: r.id,
      request_id: r.request_id,
      charge_point_id: r.charge_point_id,
      charge_point_code: r.charge_point_code,
      status: r.status,
      started_at: r.started_at,
      ended_at: r.ended_at,
      target_kwh: Number(r.target_kwh),
      delivered_kwh: Number(r.delivered_kwh),
      tariff_per_kwh: Number(r.tariff_per_kwh),
      cost: energyCost(Number(r.delivered_kwh), Number(r.tariff_per_kwh)),
      point_limit_kw: Number(r.point_limit_kw),
      duration_hours: round(Number(r.duration_hours), 3),
    }));

    const summary = summarizeSessions(sessions);
    // „Изпълнена заявка“ = приключена сесия с доставена цялата заявена енергия
    const fulfilled = sessions.filter((s) => s.status === 'completed' && s.delivered_kwh + 0.001 >= s.target_kwh).length;
    const tariff = (await pool.query('SELECT price_per_kwh, currency FROM tariff_settings WHERE id = 1')).rows[0];
    const requestCounts = (await pool.query(
      'SELECT status, COUNT(*)::int AS count FROM charging_requests GROUP BY status'
    )).rows.reduce((acc, r) => ({ ...acc, [r.status]: r.count }), {});

    // CF-18: мощност – текущата версия на плана + отчетени стойности от сесиите
    const pointFilter = req.query.charge_point_id ? Number(req.query.charge_point_id) : null;
    const site = (await pool.query('SELECT max_total_power_kw, building_reserve_kw FROM site_settings WHERE id = 1')).rows[0];
    const allocations = (await pool.query(
      `SELECT a.slot_start, a.charge_point_id, cp.code AS charge_point_code, a.power_kw
       FROM plan_allocations a JOIN charge_points cp ON cp.id = a.charge_point_id
       WHERE a.plan_id = (SELECT id FROM plans ORDER BY version DESC LIMIT 1)
         AND ($1::int IS NULL OR a.charge_point_id = $1)`,
      [pointFilter]
    )).rows.map((a) => ({ ...a, slot_start: a.slot_start.toISOString() }));
    const sessionIds = sessions.map((s) => s.id);
    const measurements = sessionIds.length ? (await pool.query(
      `SELECT (payload->>'power_kw')::numeric AS power_kw FROM events
       WHERE event_type = 'SESSION_PROGRESS' AND session_id = ANY($1) AND payload->>'power_kw' IS NOT NULL`,
      [sessionIds]
    )).rows : [];
    const power = powerStats({
      allocations,
      measurements,
      sessions,
      siteLimitKw: site ? Number(site.max_total_power_kw) - Number(site.building_reserve_kw) : 0,
    });

    res.json({
      power,
      filters: { from: req.query.from || null, to: req.query.to || null, charge_point_id: req.query.charge_point_id ? Number(req.query.charge_point_id) : null },
      tariff: tariff ? { price_per_kwh: Number(tariff.price_per_kwh), currency: tariff.currency } : null,
      ...summary,
      fulfilled_requests: fulfilled,
      requests_by_status: requestCounts,
      sessions,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
