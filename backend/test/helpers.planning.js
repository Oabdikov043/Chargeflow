'use strict';
// Помощни функции за тестовете на planning/ (CF-10/11/12)
const NOW = '2026-12-20T10:00:00.000Z';
const at = (hours, base = NOW) => new Date(Date.parse(base) + hours * 3600000).toISOString();

function points(n, limit = 11, status = {}) {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, code: `CP-0${i + 1}`, status: status[i + 1] || 'available', limit_kw: limit }));
}

function req(id, kwh, deadlineH, extra = {}) {
  return {
    id, charge_point_id: id, status: 'accepted', remaining_kwh: kwh,
    start_at: NOW, deadline_at: at(deadlineH), created_at: at(-1 + id * 0.01), ...extra,
  };
}

function snap(siteKw, pts, requests, extra = {}) {
  return { now: NOW, slot_minutes: 15, site: { available_kw: siteKw }, points: pts, requests, ...extra };
}

const five = () => [1, 2, 3, 4, 5].map((id) => req(id, 20, 4));

function slotTotals(allocs) {
  const m = new Map();
  for (const a of allocs) m.set(a.slot_start, (m.get(a.slot_start) || 0) + a.power_kw);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = { NOW, at, points, req, snap, five, slotTotals, mulberry32 };
