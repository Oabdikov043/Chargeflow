const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query('SELECT * FROM charge_points ORDER BY id ASC');
    res.json(result.rows.map((point) => ({
      ...point,
      max_power_kw: Number(point.max_power_kw),
      current_limit_kw: Number(point.current_limit_kw),
    })));
  } catch (err) {
    next(err);
  }
});

router.use(authenticate);

router.post('/', authorize('tech_admin'), async (req, res, next) => {
  const { code, location, connector_type, max_power_kw, current_limit_kw, status } = req.body || {};
  const maxPower = Number(max_power_kw);
  const currentLimit = Number(current_limit_kw);
  const validStatus = ['available', 'charging', 'faulted', 'offline'].includes(status || 'available');

  if (!code || !location || !Number.isFinite(maxPower) || maxPower <= 0 || !Number.isFinite(currentLimit) || currentLimit < 0 || currentLimit > maxPower || !validStatus) {
    return res.status(400).json({ error: 'Невалидни данни за зарядната точка.' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO charge_points (code, location, connector_type, max_power_kw, current_limit_kw, status)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [code.trim(), location.trim(), connector_type || 'Type 2', maxPower, currentLimit, status || 'available']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Вече има зарядна точка с този код.' });
    next(err);
  }
});

router.put('/:id', authorize('tech_admin'), async (req, res, next) => {
  const { code, location, connector_type, max_power_kw, current_limit_kw, status } = req.body || {};
  const maxPower = Number(max_power_kw);
  const currentLimit = Number(current_limit_kw);
  const validStatus = ['available', 'charging', 'faulted', 'offline'].includes(status);

  if (!code || !location || !Number.isFinite(maxPower) || maxPower <= 0 || !Number.isFinite(currentLimit) || currentLimit < 0 || currentLimit > maxPower || !validStatus) {
    return res.status(400).json({ error: 'Невалидни данни за зарядната точка.' });
  }

  try {
    const result = await pool.query(
      `UPDATE charge_points
       SET code=$1, location=$2, connector_type=$3, max_power_kw=$4,
           current_limit_kw=$5, status=$6, updated_at=NOW()
       WHERE id=$7 RETURNING *`,
      [code.trim(), location.trim(), connector_type || 'Type 2', maxPower, currentLimit, status, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Зарядната точка не е намерена.' });
    res.json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Вече има зарядна точка с този код.' });
    next(err);
  }
});

router.patch('/:id/status', authorize('operator', 'tech_admin'), async (req, res, next) => {
  const { status } = req.body || {};
  if (!['available', 'charging', 'faulted', 'offline'].includes(status)) {
    return res.status(400).json({ error: 'Невалиден статус на зарядната точка.' });
  }

  try {
    const result = await pool.query(
      'UPDATE charge_points SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *',
      [status, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Зарядната точка не е намерена.' });
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
