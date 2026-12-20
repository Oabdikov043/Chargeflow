'use strict';
// Предупреждения (FR-43, FR-44, CF-12): по заявка, за претоварване на обекта и при промяна на състоянието.
const { EPS, round } = require('./util');

const RANK = { feasible: 0, partial: 1, infeasible: 2 };
const UNUSABLE = new Set(['faulted', 'offline', 'unavailable']);

function requestWarnings(model, ev) {
  const out = [];
  ev.results.forEach((r, i) => {
    if (!r.reason) return;
    out.push({
      code: r.reason,
      severity: r.feasibility === 'infeasible' ? 'critical' : 'warning',
      message: `Заявка #${r.request_id}: ${r.message || r.reason} Очаквани ${r.expected_kwh} kWh, недостиг ${r.shortfall_kwh} kWh.`,
      request_id: r.request_id,
      charge_point_id: model.reqs[i].pointId,
      shortfall_kwh: r.shortfall_kwh,
    });
  });
  return out;
}

/** Търсене (всяка заявка с максималната си полезна мощност) над лимита на обекта. */
function siteWarnings(model, ev) {
  const out = [];
  const demand = new Array(model.T).fill(0);
  for (const r of model.reqs) {
    if (!r.active) continue;
    for (const u of r.uses) demand[u.t] += Math.min(r.capKw, r.remaining / u.hours);
  }
  let slots = 0;
  let peak = 0;
  let first = -1;
  for (let t = 0; t < model.T; t++) {
    if (demand[t] > model.siteKw + 1e-6) {
      slots++;
      if (first < 0) first = t;
      peak = Math.max(peak, demand[t]);
    }
  }
  if (slots > 0) {
    const anyShort = ev.results.some((r) => r.feasibility !== 'feasible');
    out.push({
      code: 'DEMAND_EXCEEDS_CAPACITY',
      severity: anyShort ? 'warning' : 'info',
      message: `Търсенето надвишава лимита на обекта (${round(model.siteKw, 2)} kW) в ${slots} интервала (пик ${round(peak, 2)} kW); мощността е разпределена по приоритет.`,
      details: { limit_kw: round(model.siteKw, 2), peak_demand_kw: round(peak, 2), slots, first_slot: new Date(model.t0 + first * model.slotMs).toISOString() },
    });
  }
  if (model.truncated) {
    out.push({ code: 'HORIZON_TRUNCATED', severity: 'warning', message: 'Планът е ограничен до максималния хоризонт; заявки с по-късен срок са планирани само до него.' });
  }
  return out;
}

/** Предупреждения за промяна спрямо предишното състояние (нов автомобил, намален капацитет, отказ). */
function changeWarnings(model, snapshot, ev, previous) {
  const out = [];
  const nowSite = Number(snapshot.site.available_kw);
  if (Number.isFinite(previous.site_available_kw) && nowSite < Number(previous.site_available_kw) - 1e-9) {
    out.push({
      code: 'CAPACITY_REDUCED', severity: 'warning',
      message: `Наличният капацитет е намален от ${previous.site_available_kw} на ${nowSite} kW; планът е преизчислен.`,
      details: { from_kw: previous.site_available_kw, to_kw: nowSite },
    });
  }
  const prevPoints = new Map((previous.points || []).map((p) => [p.id, p]));
  const activeByPoint = new Set(model.reqs.filter((r) => r.remaining > EPS).map((r) => r.pointId));
  for (const p of snapshot.points) {
    const was = prevPoints.get(p.id);
    if (!was) continue;
    const wasUp = !UNUSABLE.has(was.status);
    const isUp = !UNUSABLE.has(p.status);
    const label = p.code || `#${p.id}`;
    if (wasUp && !isUp) {
      out.push({
        code: 'POINT_FAILED', severity: 'critical', charge_point_id: p.id,
        message: `Точка ${label} е ${p.status === 'offline' ? 'недостъпна' : 'неизправна'}; капацитетът ѝ е изключен от плана${activeByPoint.has(p.id) ? ' и има засегнати заявки' : ''}.`,
      });
    } else if (wasUp && isUp && Number(p.limit_kw) < Number(was.limit_kw) - 1e-9) {
      out.push({
        code: 'POINT_LIMIT_REDUCED', severity: 'warning', charge_point_id: p.id,
        message: `Лимитът на точка ${label} е намален от ${was.limit_kw} на ${p.limit_kw} kW.`,
      });
    }
  }
  if (previous.requests) {
    const prevReq = new Map(previous.requests.map((r) => [r.request_id, r.feasibility]));
    model.reqs.forEach((r, i) => {
      const before = prevReq.get(r.id);
      const after = ev.results[i].feasibility;
      if (before === undefined) {
        out.push({ code: 'NEW_REQUEST', severity: 'info', request_id: r.id, charge_point_id: r.pointId, message: `Нова заявка #${r.id}: планът е преизчислен.` });
      } else if (RANK[after] > RANK[before]) {
        out.push({
          code: 'REQUEST_DEGRADED', severity: after === 'infeasible' ? 'critical' : 'warning', request_id: r.id, charge_point_id: r.pointId,
          message: `Заявка #${r.id}: изпълнимостта се влоши (${before} → ${after}).`,
        });
      }
    });
  }
  return out;
}

/** Компактно състояние, което се подава като snapshot.previous при следващото планиране. */
function toPreviousContext(snapshot, result) {
  return {
    site_available_kw: Number(snapshot.site.available_kw),
    points: snapshot.points.map((p) => ({ id: p.id, status: p.status, limit_kw: Number(p.limit_kw) })),
    requests: result.requests.map((r) => ({ request_id: r.request_id, feasibility: r.feasibility })),
  };
}

module.exports = { requestWarnings, siteWarnings, changeWarnings, toPreviousContext };
