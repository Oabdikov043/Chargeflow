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

module.exports = { SLOT_HOURS, round, energyFromIntervals, energyCost, capacityUtilization, summarizeSessions };
