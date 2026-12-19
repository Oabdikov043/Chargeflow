const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

function isValidNumber(value) {
  if (value === undefined || value === null || value === '') return false;
  return typeof value !== 'boolean' && String(value).trim() !== '' && Number.isFinite(Number(value));
}

async function buildPowerSummary() {
  const siteResult = await pool.query('SELECT * FROM site_settings WHERE id = 1');
  const pointsResult = await pool.query('SELECT * FROM charge_points ORDER BY id ASC');

  const site = siteResult.rows[0];
  const maxTotal = Number(site.max_total_power_kw);
  const reserve = Number(site.building_reserve_kw);
  const availableForEv = maxTotal - reserve;

  const points = pointsResult.rows.map((p) => ({
    id: p.id,
    code: p.code,
    location: p.location,
    status: p.status,
    max_power_kw: Number(p.max_power_kw),
    current_limit_kw: Number(p.current_limit_kw),
  }));

  const configuredCeilingSum = points.reduce((sum, p) => sum + p.current_limit_kw, 0);
  const activeChargingPoints = points.filter((p) => p.status === 'charging').length;

  return {
    max_total_power_kw: maxTotal,
    building_reserve_kw: reserve,
    available_for_ev_kw: availableForEv,
    // These are theoretical per-point upper bounds, not actual allocated kW.
    configured_point_limits_sum_kw: Number(configuredCeilingSum.toFixed(2)),
    // Kept for compatibility with the original frontend, but NOT a live allocation.
    assigned_limits_kw: Number(configuredCeilingSum.toFixed(2)),
    free_power_kw: null, // Requires actual plan allocations; do not invent free power.
    allocation_data_available: false,
    active_charging_points: activeChargingPoints,
    total_points: points.length,
    points,
  };
}

// Всички маршрути тук са за operator и tech_admin
router.use(authenticate, authorize('operator', 'tech_admin'));

// GET /api/power/summary — удобно за таблото на фронт енда
router.get('/summary', async (req, res, next) => {
  try {
    const summary = await buildPowerSummary();
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/power/charge-points/:id/limit — промяна на лимит на една точка
router.patch('/charge-points/:id/limit', authorize('tech_admin'), async (req, res, next) => {
  const { limit_kw, reason } = req.body || {};
  if (!isValidNumber(limit_kw) || Number(limit_kw) < 0) {
    return res.status(400).json({ error: 'limit_kw трябва да е валидно неотрицателно число.' });
  }
  const newLimit = Number(limit_kw);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const pointResult = await client.query(
      'SELECT * FROM charge_points WHERE id = $1 FOR UPDATE', [req.params.id]
    );
    if (!pointResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Зарядната точка не е намерена.' });
    }
    const point = pointResult.rows[0];
    const maxPower = Number(point.max_power_kw);
    const oldLimit = Number(point.current_limit_kw);
    if (newLimit > maxPower) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Лимитът надвишава максимума ${maxPower} kW на точката.` });
    }
    // Per-point limit is a ceiling; the Planner enforces the site's shared power budget.
    const updated = await client.query(
      `UPDATE charge_points SET current_limit_kw=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
      [newLimit, req.params.id]
    );
    if (newLimit !== oldLimit) {
      await client.query(
        `INSERT INTO power_limit_logs (charge_point_id, changed_by, old_limit_kw, new_limit_kw, reason)
         VALUES ($1,$2,$3,$4,$5)`,
        [req.params.id, req.user.id, oldLimit, newLimit, reason || 'Ръчна промяна на лимит']
      );
    }
    await client.query('COMMIT');
    res.json({ charge_point: {
      ...updated.rows[0], max_power_kw: maxPower, current_limit_kw: newLimit,
    }, replan_required: newLimit !== oldLimit });
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('Rollback failed:', rollbackError); }
    }
    next(err);
  } finally {
    if (client) client.release();
  }
});

// GET /api/power/logs — последните 50 промени
router.get('/logs', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT l.id, l.old_limit_kw, l.new_limit_kw, l.reason, l.created_at,
              cp.code AS charge_point_code,
              u.name AS changed_by_name, u.email AS changed_by_email
       FROM power_limit_logs l
       LEFT JOIN charge_points cp ON l.charge_point_id = cp.id
       LEFT JOIN users u ON l.changed_by = u.id
       ORDER BY l.created_at DESC
       LIMIT 50`
    );

    res.json(
      result.rows.map((row) => ({
        ...row,
        old_limit_kw: row.old_limit_kw !== null ? Number(row.old_limit_kw) : null,
        new_limit_kw: Number(row.new_limit_kw),
      }))
    );
  } catch (err) {
    next(err);
  }
});

module.exports = router;

