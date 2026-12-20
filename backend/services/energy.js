// CF-18: изчисляване на доставена енергия и ориентировъчен разход (FR-31, FR-46, FR-47).
// Чисти функции – еднакъв вход дава еднакъв резултат (NFR-10). Без плащания/фактуриране.

const SLOT_HOURS = 0.25; // 15-минутни интервали

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

// E = Σ p(t) · Δt   (kW · h = kWh)
function energyFromIntervals(powersKw, slotHours = SLOT_HOURS) {
  if (!Array.isArray(powersKw)) throw new TypeError('powersKw трябва да е масив.');
  const total = powersKw.reduce((sum, p) => {
    const value = Number(p);
    if (!Number.isFinite(value) || value < 0) throw new RangeError('Мощността трябва да е неотрицателно число.');
    return sum + value * slotHours;
  }, 0);
  return round(total, 3);
}

// Разход = kWh × фиксирана тарифа, закръглен до стотинка/цент
function energyCost(kwh, pricePerKwh) {
  const energy = Number(kwh);
  const price = Number(pricePerKwh);
  if (!Number.isFinite(energy) || energy < 0) throw new RangeError('Енергията трябва да е неотрицателна.');
  if (!Number.isFinite(price) || price < 0) throw new RangeError('Тарифата трябва да е неотрицателна.');
  return round(energy * price, 2);
}

/**
 * Използван капацитет на сесиите: доставено / (лимит на точката × продължителност).
 * Претеглено по продължителност: Σdelivered / Σ(cap·hours). Връща % или null.
 */
function capacityUtilization(sessions) {
  let delivered = 0;
  let possible = 0;
  for (const s of sessions) {
    const hours = Math.max(0, Number(s.duration_hours) || 0);
    const cap = Math.max(0, Number(s.point_limit_kw) || 0);
    delivered += Math.max(0, Number(s.delivered_kwh) || 0);
    possible += cap * hours;
  }
  if (possible <= 0) return null;
  return round(Math.min(100, (delivered / possible) * 100), 1);
}

/**
 * Обобщава списък от сесии (вече с delivered_kwh и tariff_per_kwh) в отчет.
 */
function summarizeSessions(sessions) {
  const byDay = new Map();
  let totalEnergy = 0;
  let totalCost = 0;
  let completed = 0;

  for (const s of sessions) {
    const kwh = Number(s.delivered_kwh) || 0;
    const cost = energyCost(kwh, s.tariff_per_kwh);
    totalEnergy += kwh;
    totalCost += cost;
    if (s.status === 'completed') completed += 1;
    const day = new Date(s.started_at).toISOString().slice(0, 10);
    const entry = byDay.get(day) || { date: day, energy_kwh: 0, cost: 0, sessions: 0 };
    entry.energy_kwh = round(entry.energy_kwh + kwh, 3);
    entry.cost = round(entry.cost + cost, 2);
    entry.sessions += 1;
    byDay.set(day, entry);
  }

  return {
    total_energy_kwh: round(totalEnergy, 3),
    estimated_cost: round(totalCost, 2),
    sessions_count: sessions.length,
    completed_sessions: completed,
    utilization_pct: capacityUtilization(sessions),
    by_day: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/**
 * CF-18: статистика за мощността.
 * @param {object} input
 * @param {Array<{slot_start, charge_point_id, charge_point_code, power_kw}>} input.allocations  разпределения от плана
 * @param {Array<{power_kw}>} input.measurements  отчетени мощности от сесиите (SESSION_PROGRESS)
 * @param {Array<{delivered_kwh, duration_hours}>} input.sessions  за средна мощност на зареждане
 * @param {number} input.siteLimitKw
 */
function powerStats({ allocations = [], measurements = [], sessions = [], siteLimitKw = 0 } = {}) {
  const perSlot = new Map();
  const perPoint = new Map();
  for (const a of allocations) {
    const p = Math.max(0, Number(a.power_kw) || 0);
    perSlot.set(a.slot_start, (perSlot.get(a.slot_start) || 0) + p);
    const entry = perPoint.get(a.charge_point_id) || {
      charge_point_id: a.charge_point_id, charge_point_code: a.charge_point_code, peak_kw: 0, planned_kwh: 0,
    };
    entry.peak_kw = Math.max(entry.peak_kw, p);
    entry.planned_kwh += p * SLOT_HOURS;
    perPoint.set(a.charge_point_id, entry);
  }
  const slotTotals = [...perSlot.values()];
  const plannedPeak = slotTotals.length ? Math.max(...slotTotals) : 0;
  const plannedAvg = slotTotals.length ? slotTotals.reduce((s, v) => s + v, 0) / slotTotals.length : 0;

  // Липсващо измерване (null) не е 0 kW – пропуска се
  const measured = measurements
    .filter((m) => m.power_kw !== null && m.power_kw !== undefined && m.power_kw !== '')
    .map((m) => Number(m.power_kw))
    .filter((v) => Number.isFinite(v) && v >= 0);

  let energy = 0;
  let hours = 0;
  for (const s of sessions) {
    const h = Math.max(0, Number(s.duration_hours) || 0);
    let kwh = Math.max(0, Number(s.delivered_kwh) || 0);
    // Колонката физически не може да даде повече от лимита си: при много кратка
    // (симулирана) сесия средната мощност не трябва да излиза над него.
    if (s.point_limit_kw !== undefined && s.point_limit_kw !== null) {
      kwh = Math.min(kwh, Math.max(0, Number(s.point_limit_kw) || 0) * h);
    }
    energy += kwh;
    hours += h;
  }

  return {
    site_limit_kw: round(siteLimitKw, 2),
    planned_peak_kw: round(plannedPeak, 2),
    planned_avg_kw: round(plannedAvg, 2),
    planned_peak_utilization_pct: siteLimitKw > 0 ? round((plannedPeak / siteLimitKw) * 100, 1) : null,
    planned_slots: slotTotals.length,
    measured_peak_kw: measured.length ? round(Math.max(...measured), 2) : null,
    measured_avg_kw: measured.length ? round(measured.reduce((s, v) => s + v, 0) / measured.length, 2) : null,
    measured_samples: measured.length,
    avg_charging_power_kw: hours > 0 ? round(energy / hours, 2) : null,
    by_point: [...perPoint.values()]
      .map((p) => ({ ...p, peak_kw: round(p.peak_kw, 2), planned_kwh: round(p.planned_kwh, 3) }))
      .sort((a, b) => a.charge_point_id - b.charge_point_id),
  };
}

module.exports = { SLOT_HOURS, round, energyFromIntervals, energyCost, capacityUtilization, summarizeSessions, powerStats };
