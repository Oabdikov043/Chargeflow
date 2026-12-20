'use strict';
// Нормализиране на snapshot-а: 15-минутни интервали, прозорец на всяка заявка, ограничения.
const { EPS, HOUR_MS, num, overlapHours, toMs } = require('./util');

const DEFAULT_MAX_SLOTS = 672; // 7 дни
const UNUSABLE_STATUSES = new Set(['faulted', 'offline', 'unavailable']);

function assertShape(s) {
  if (!s || typeof s !== 'object') throw new TypeError('Snapshot липсва.');
  if (!s.site || !Number.isFinite(Number(s.site.available_kw))) throw new TypeError('snapshot.site.available_kw е задължително число.');
  if (!Array.isArray(s.points) || !Array.isArray(s.requests)) throw new TypeError('snapshot.points и snapshot.requests трябва да са масиви.');
}

/**
 * Модел: reqs са подредени по правилото за равенство (краен срок → подаване → id);
 * индексът в масива е „рангът“ на заявката.
 * Всяка заявка има uses = [{t, hours}] – интервалите, в които може да получава мощност.
 */
function buildModel(snapshot, config = {}) {
  assertShape(snapshot);
  const slotMinutes = num(snapshot.slot_minutes) > 0 ? num(snapshot.slot_minutes) : 15;
  const slotMs = slotMinutes * 60000;
  const nowMs = toMs(snapshot.now, 'now');
  const t0 = Math.floor(nowMs / slotMs) * slotMs;
  const siteKw = Math.max(0, num(snapshot.site.available_kw));
  const maxSlots = Math.max(1, Math.floor(num(config.max_horizon_slots, DEFAULT_MAX_SLOTS)));

  const points = new Map();
  for (const p of snapshot.points) {
    if (points.has(p.id)) throw new TypeError(`Дублирана точка ${p.id}.`);
    points.set(p.id, {
      id: p.id,
      limitKw: Math.max(0, num(p.limit_kw)),
      minKw: Math.max(0, num(p.min_kw)),
      usable: !UNUSABLE_STATUSES.has(String(p.status)),
    });
  }

  const seen = new Set();
  const reqs = snapshot.requests.map((r) => {
    if (seen.has(r.id)) throw new TypeError(`Дублирана заявка ${r.id}.`);
    seen.add(r.id);
    const point = points.get(r.charge_point_id);
    const vehicle = num(r.vehicle_max_kw, Infinity);
    const startMs = toMs(r.start_at, `requests[${r.id}].start_at`);
    const deadlineMs = toMs(r.deadline_at, `requests[${r.id}].deadline_at`);
    return {
      id: r.id,
      pointId: r.charge_point_id,
      point,
      remaining: Math.max(0, num(r.remaining_kwh)),
      capKw: point ? Math.max(0, Math.min(point.limitKw, vehicle > 0 ? vehicle : 0)) : 0,
      startMs,
      deadlineMs,
      createdMs: r.created_at ? toMs(r.created_at, `requests[${r.id}].created_at`) : startMs,
      uses: [],
      totalHours: 0,
      blocked: !point || !point.usable,
      active: false,
    };
  });
  reqs.sort((a, b) => a.deadlineMs - b.deadlineMs || a.createdMs - b.createdMs || a.id - b.id);

  // Хоризонт: до най-късния краен срок на заявка, която има смисъл да се планира
  let horizonEnd = nowMs;
  for (const r of reqs) if (r.remaining > EPS && !r.blocked) horizonEnd = Math.max(horizonEnd, r.deadlineMs);
  const wanted = Math.max(0, Math.ceil((horizonEnd - t0) / slotMs));
  const T = Math.min(wanted, maxSlots);
  const truncated = wanted > maxSlots;

  const hmax = new Array(T).fill(0);
  for (const r of reqs) {
    if (r.remaining <= EPS || r.blocked) continue;
    const from = Math.max(r.startMs, nowMs);
    const to = r.deadlineMs;
    if (to > from) {
      const first = Math.max(0, Math.floor((from - t0) / slotMs));
      const last = Math.min(T - 1, Math.ceil((to - t0) / slotMs) - 1);
      for (let t = first; t <= last; t++) {
        const slotStart = t0 + t * slotMs;
        const hours = overlapHours(slotStart, slotStart + slotMs, from, to);
        if (hours > EPS) {
          r.uses.push({ t, hours });
          r.totalHours += hours;
          if (hours > hmax[t]) hmax[t] = hours;
        }
      }
    }
    r.active = r.capKw > EPS && r.uses.length > 0;
  }

  return { slotMs, slotHours: slotMs / HOUR_MS, nowMs, t0, T, siteKw, truncated, points, reqs, hmax };
}

module.exports = { buildModel, UNUSABLE_STATUSES, DEFAULT_MAX_SLOTS };
