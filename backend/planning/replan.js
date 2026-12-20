'use strict';
// CF-12: динамично препланиране – "преди/след" при нов автомобил, намален капацитет или отказ.
const { plan } = require('./engine');
const { toPreviousContext } = require('./warnings');

function applyChanges(snapshot, changes = {}) {
  const next = JSON.parse(JSON.stringify({ ...snapshot, previous: undefined }));
  if (changes.site_available_kw !== undefined) next.site.available_kw = Number(changes.site_available_kw);
  for (const c of changes.point_limits || []) {
    const p = next.points.find((x) => x.id === c.id);
    if (!p) throw new RangeError(`Непозната точка ${c.id}.`);
    p.limit_kw = Number(c.limit_kw);
  }
  for (const c of changes.point_status || []) {
    const p = next.points.find((x) => x.id === c.id);
    if (!p) throw new RangeError(`Непозната точка ${c.id}.`);
    p.status = String(c.status);
  }
  let seq = 0;
  for (const r of changes.new_requests || []) {
    if (!next.points.some((p) => p.id === r.charge_point_id)) throw new RangeError(`Непозната точка ${r.charge_point_id}.`);
    next.requests.push({
      id: -(++seq),
      charge_point_id: r.charge_point_id,
      status: 'submitted',
      remaining_kwh: Number(r.energy_kwh),
      start_at: r.start_at,
      deadline_at: r.deadline_at,
      created_at: next.now,
      ...(r.vehicle_max_kw !== undefined ? { vehicle_max_kw: Number(r.vehicle_max_kw) } : {}),
    });
  }
  return next;
}

// Планира "преди", после "след" с контекст за промяната → валиден план + предупреждения. */
function replan(before, after, config = {}) {
  const planBefore = plan({ ...before, previous: null }, config);
  const planAfter = plan({ ...after, previous: toPreviousContext(before, planBefore) }, config);
  return { before: planBefore, after: planAfter };
}

module.exports = { applyChanges, replan };
