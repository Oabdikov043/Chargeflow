'use strict';

const HOUR_MS = 3600000;
const EPS = 1e-9;

function toMs(value, field) {
  const ms = typeof value === 'string' || value instanceof Date ? Date.parse(String(value)) : NaN;
  if (!Number.isFinite(ms)) throw new TypeError(`Невалидна дата в ${field}: ${String(value)}`);
  return ms;
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value, digits) {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}

/** Закръгляне НАДОЛУ до 0,1 W – закръглената мощност никога не надвишава лимитите. */
function floorKw(p) {
  return Math.max(0, Math.floor(p * 10000 + 1e-6) / 10000);
}

/** Припокриване (в часове) на [a1,a2) и [b1,b2), зададени в ms. */
function overlapHours(a1, a2, b1, b2) {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1)) / HOUR_MS;
}

module.exports = { HOUR_MS, EPS, toMs, num, round, floorKw, overlapHours };
