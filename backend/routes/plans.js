// CF-09: текущ план и ръчно преизчисляване (напр. след replan_required от /api/site или /api/power)
const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { getCurrentPlan, recomputeSafely } = require('../services/planningService');
const { getPlanningEngine } = require('../services/planningEngine');

const router = express.Router();
router.use(authenticate, authorize('operator', 'tech_admin'));

// GET /api/plans/current
router.get('/current', async (req, res, next) => {
  try {
    const plan = await getCurrentPlan();
    res.json({ engine_loaded: getPlanningEngine().name || 'unknown', plan });
  } catch (err) {
    next(err);
  }
});

// POST /api/plans/recompute {reason?}
router.post('/recompute', async (req, res, next) => {
  try {
    const trigger = typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? `manual:${req.body.reason.trim().slice(0, 40)}`
      : 'manual';
    const result = await recomputeSafely({ trigger, actorId: req.user.id });
    if (!result.ok) {
      return res.status(409).json({ error: 'Планът не беше преизчислен.', code: result.error, details: result.violations });
    }
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
