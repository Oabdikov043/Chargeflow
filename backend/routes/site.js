const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query('SELECT * FROM site_settings WHERE id = 1');
    if (!result.rows.length) {
      return res.status(404).json({ error: 'Настройките на обекта не са намерени.' });
    }

    const site = result.rows[0];
    const maxTotal = Number(site.max_total_power_kw);
    const reserve = Number(site.building_reserve_kw);
    res.json({
      ...site,
      max_total_power_kw: maxTotal,
      building_reserve_kw: reserve,
      available_for_ev_kw: maxTotal - reserve,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/', authenticate, authorize('tech_admin'), async (req, res, next) => {
  const { name, address, max_total_power_kw, building_reserve_kw, default_point_limit_kw } = req.body || {};

  const values = [max_total_power_kw, building_reserve_kw, default_point_limit_kw].map(Number);
  if (!name || typeof name !== 'string' || values.some((value) => !Number.isFinite(value) || value < 0)) {
    return res.status(400).json({ error: 'Невалидни данни за настройките на обекта.' });
  }

  if (values[0] <= 0 || values[1] >= values[0] || values[2] <= 0) {
    return res.status(400).json({ error: 'Невалидни стойности за общата мощност и резервите.' });
  }

  try {
    const result = await pool.query(
      `UPDATE site_settings
       SET name=$1, address=$2, max_total_power_kw=$3,
           building_reserve_kw=$4, default_point_limit_kw=$5, updated_at=NOW()
       WHERE id=1
       RETURNING *`,
      [name.trim(), address || null, values[0], values[1], values[2]]
    );
    res.json({ ...result.rows[0], replan_required: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
