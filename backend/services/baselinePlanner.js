// CF-09: ВРЕМЕНЕН базов Planner (EDF – първо най-ранен краен срок).
// Служи само докато алгоритъмът на Манол (CF-11/CF-12) бъде включен – виж
// services/planningEngine.js и docs/PLANNER_CONTRACT.md. Не претендира за оптимум.
//
// Чиста, детерминистична функция: plan(snapshot) -> PlanResult (същия договор като на Манол).

const EPS = 1e-9;

function floorToSlot(ms, slotMs) {
  return Math.floor(ms / slotMs) * slotMs;
}

function round(value, digits) {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}

function plan(snapshot) {
  const slotMs = (snapshot.slot_minutes || 15) * 60000;
  const nowMs = new Date(snapshot.now).getTime();
  const siteKw = Math.max(0, Number(snapshot.site.available_kw) || 0);

  const points = new Map(snapshot.points.map((p) => [p.id, p]));
  const usable = (p) => p && !['faulted', 'offline'].includes(p.status);

  // Стабилна подредба: deadline → created_at → id (tie-break от СПИ)
  const requests = snapshot.requests
    .map((r) => ({
      ...r,
      startMs: new Date(r.start_at).getTime(),
      deadlineMs: new Date(r.deadline_at).getTime(),
      createdMs: new Date(r.created_at).getTime(),
      remaining: Math.max(0, Number(r.remaining_kwh) || 0),
      delivered: 0,
    }))
    .sort((a, b) => a.deadlineMs - b.deadlineMs || a.createdMs - b.createdMs || a.id - b.id);

  const allocations = [];
  const warnings = [];
  let idleKwWithDemand = 0;

  const horizonEnd = requests.reduce((max, r) => Math.max(max, r.deadlineMs), nowMs);

  for (let slot = floorToSlot(nowMs, slotMs); slot < horizonEnd; slot += slotMs) {
    const slotEnd = slot + slotMs;
    let siteLeft = siteKw;
    const pointLeft = new Map(); // остатък на всяка колонка в този интервал
    let demand = false;

    for (const r of requests) {
      if (r.remaining - r.delivered <= EPS) continue;
      const from = Math.max(slot, r.startMs, nowMs);
      const to = Math.min(slotEnd, r.deadlineMs);
      if (to <= from) continue;
      const point = points.get(r.charge_point_id);
      if (!usable(point)) continue;
      demand = true;

      const hours = (to - from) / 3600000;
      const needKw = (r.remaining - r.delivered) / hours;
      const left = pointLeft.has(point.id) ? pointLeft.get(point.id) : Number(point.limit_kw);
      const power = round(Math.max(0, Math.min(needKw, left, siteLeft)), 2);
      if (power <= 0) continue;

      siteLeft = round(siteLeft - power, 2);
      pointLeft.set(point.id, round(left - power, 2));
      r.delivered += power * hours;
      allocations.push({
        request_id: r.id,
        charge_point_id: r.charge_point_id,
        slot_start: new Date(slot).toISOString(),
        power_kw: power,
      });
    }
    if (demand) idleKwWithDemand += Math.max(0, siteLeft);
  }

  const results = requests.map((r) => {
    const point = points.get(r.charge_point_id);
    const expected = round(Math.min(r.delivered, r.remaining), 3);
    const shortfall = round(Math.max(0, r.remaining - expected), 3);
    let feasibility = 'feasible';
    let reason = null;
    if (!usable(point)) {
      feasibility = 'infeasible';
      reason = 'POINT_UNAVAILABLE';
    } else if (r.deadlineMs <= nowMs) {
      feasibility = shortfall > 0.001 ? 'infeasible' : 'feasible';
      reason = shortfall > 0.001 ? 'DEADLINE_PASSED' : null;
    } else if (shortfall > 0.001) {
      feasibility = expected > 0.001 ? 'partial' : 'infeasible';
      reason = 'INSUFFICIENT_CAPACITY';
    }
    if (reason) warnings.push({ code: reason, request_id: r.id, shortfall_kwh: shortfall });
    return { request_id: r.id, expected_kwh: expected, shortfall_kwh: shortfall, feasibility, reason };
  });

  return {
    engine: 'baseline-edf-v1',
    allocations,
    requests: results,
    metrics: {
      completed_requests: results.filter((r) => r.feasibility === 'feasible').length,
      undelivered_kwh: round(results.reduce((s, r) => s + r.shortfall_kwh, 0), 3),
      idle_kw_with_demand: round(idleKwWithDemand, 2),
      cost: null,
    },
    warnings,
  };
}

module.exports = { name: 'baseline-edf-v1', plan };
