'use strict';
// Express маршрут „what-if“: оператор/техн. админ проверява ефекта от промяна, без запис в базата.
const express = require('express');
const { applyChanges, replan } = require('./replan');

const bad = (message) => ({ error: message, message, code: 'VALIDATION_ERROR' });

function summarize(r) {
  const slots = new Map();
  for (const a of r.allocations) slots.set(a.slot_start, Number(((slots.get(a.slot_start) || 0) + a.power_kw).toFixed(4)));
  return {
    engine: r.engine, strategy: r.strategy, metrics: r.metrics, requests: r.requests, warnings: r.warnings,
    slots: [...slots.entries()].map(([slot_start, total_kw]) => ({ slot_start, total_kw })),
  };
}

function validateChanges(ch) {
  if (ch === null || typeof ch !== 'object' || Array.isArray(ch)) return 'changes трябва да е обект.';
  if (ch.site_available_kw !== undefined && !(Number(ch.site_available_kw) >= 0)) return 'site_available_kw трябва да е число >= 0.';
  for (const l of ch.point_limits || []) if (!Number.isInteger(l?.id) || !(Number(l.limit_kw) >= 0)) return 'point_limits: {id, limit_kw>=0}.';
  for (const s of ch.point_status || []) if (!Number.isInteger(s?.id) || typeof s.status !== 'string') return 'point_status: {id, status}.';
  for (const r of ch.new_requests || []) {
    if (!Number.isInteger(r?.charge_point_id) || !(Number(r.energy_kwh) > 0)) return 'new_requests: {charge_point_id, energy_kwh>0, start_at, deadline_at}.';
    const s = Date.parse(r.start_at);
    const d = Date.parse(r.deadline_at);
    if (!Number.isFinite(s) || !Number.isFinite(d) || d <= s) return 'new_requests: deadline_at трябва да е след start_at.';
  }
  return null;
}

/**
 * @param {{authenticate: Function, authorize: Function, loadSnapshot: () => Promise<object>}} deps
 */
function createPlannerRouter({ authenticate, authorize, loadSnapshot }) {
  const router = express.Router();
  router.use(authenticate, authorize('operator', 'tech_admin'));

  // POST /api/planner/preview  { changes?, snapshot? } → { before, after } без запис в базата
  router.post('/preview', async (req, res, next) => {
    try {
      const body = req.body || {};
      const problem = validateChanges(body.changes ?? {});
      if (problem) return res.status(422).json(bad(problem));
      const base = body.snapshot || (await loadSnapshot());
      let after;
      try {
        after = applyChanges(base, body.changes || {});
      } catch (err) {
        if (err instanceof RangeError || err instanceof TypeError) return res.status(422).json(bad(err.message));
        throw err;
      }
      const { before: b, after: a } = replan(base, after);
      return res.json({ hypothetical: true, before: summarize(b), after: summarize(a) });
    } catch (err) {
      if (err instanceof TypeError || err instanceof RangeError) return res.status(422).json(bad(err.message));
      return next(err);
    }
  });

  return router;
}

module.exports = { createPlannerRouter };
