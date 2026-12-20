'use strict';
// Независима проверка на инвариантите (архитектура 4.1.2, NFR-03): работи само със snapshot + разпределения.
const { num, overlapHours, toMs } = require('./util');
const { UNUSABLE_STATUSES } = require('./model');

const TOL = 1e-6;

function validatePlanInvariants(snapshot, result) {
  const v = [];
  const slotMs = (num(snapshot.slot_minutes) > 0 ? num(snapshot.slot_minutes) : 15) * 60000;
  const nowMs = toMs(snapshot.now, 'now');
  const t0 = Math.floor(nowMs / slotMs) * slotMs;
  const site = Math.max(0, num(snapshot.site.available_kw));
  const points = new Map(snapshot.points.map((p) => [p.id, p]));
  const requests = new Map(snapshot.requests.map((r) => [r.id, r]));
  const perSlot = new Map();
  const perPointSlot = new Map();
  const perRequest = new Map();
  const seen = new Set();

  for (const a of result.allocations) {
    const req = requests.get(a.request_id);
    const point = points.get(a.charge_point_id);
    const p = Number(a.power_kw);
    const slot = Date.parse(a.slot_start);
    if (!req) { v.push(`Непозната заявка ${a.request_id}.`); continue; }
    if (!point) { v.push(`Непозната точка ${a.charge_point_id}.`); continue; }
    if (req.charge_point_id !== point.id) v.push(`Заявка ${req.id} е разпределена към чужда точка ${point.id}.`);
    if (!Number.isFinite(p) || p < 0) { v.push(`Невалидна мощност ${a.power_kw}.`); continue; }
    if (!Number.isFinite(slot) || slot < t0 || (slot - t0) % slotMs !== 0) { v.push(`Невалиден slot_start ${a.slot_start}.`); continue; }
    const dup = `${req.id}@${slot}`;
    if (seen.has(dup)) v.push(`Дублирано разпределение за заявка ${req.id} в ${a.slot_start}.`);
    seen.add(dup);
    if (p <= 0) continue;

    if (UNUSABLE_STATUSES.has(String(point.status))) v.push(`Мощност към неизправна/недостъпна точка ${point.code || point.id}.`);
    const cap = Math.min(num(point.limit_kw), num(req.vehicle_max_kw, Infinity));
    if (p > cap + TOL) v.push(`Заявка ${req.id}: ${p} kW > ограничение ${cap} kW.`);
    const hours = overlapHours(slot, slot + slotMs, Math.max(toMs(req.start_at, 'start_at'), nowMs), toMs(req.deadline_at, 'deadline_at'));
    if (hours <= 0) v.push(`Заявка ${req.id} получава мощност извън своя прозорец (${a.slot_start}).`);
    const min = num(point.min_kw);
    if (min > 0 && p < min - 1e-9) v.push(`Заявка ${req.id}: ${p} kW < минимална мощност ${min} kW.`);

    perSlot.set(slot, (perSlot.get(slot) || 0) + p);
    const k = `${point.id}@${slot}`;
    perPointSlot.set(k, (perPointSlot.get(k) || 0) + p);
    perRequest.set(req.id, (perRequest.get(req.id) || 0) + p * hours);
  }
  for (const [slot, total] of perSlot) {
    if (total > site + TOL) v.push(`Интервал ${new Date(slot).toISOString()}: ${total.toFixed(4)} kW > лимит ${site} kW.`);
  }
  for (const [key, total] of perPointSlot) {
    const [pid, slot] = key.split('@').map(Number);
    const limit = num(points.get(pid).limit_kw);
    if (total > limit + TOL) v.push(`Точка ${pid} в ${new Date(slot).toISOString()}: ${total.toFixed(4)} kW > ${limit} kW.`);
  }
  for (const [id, e] of perRequest) {
    const remaining = Math.max(0, num(requests.get(id).remaining_kwh));
    if (e > remaining + TOL) v.push(`Заявка ${id}: планирани ${e.toFixed(4)} kWh > оставащи ${remaining} kWh.`);
  }
  return v;
}

module.exports = { validatePlanInvariants };
