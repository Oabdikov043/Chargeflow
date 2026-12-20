// CF-09: интеграция „заявки ↔ планиране“.
// Събира snapshot от PostgreSQL, вика engine-а (Манол или baseline), проверява
// инвариантите, записва нова неизменима версия на плана и обновява заявките,
// сесиите и предупрежденията. Самият engine никога не пипа базата.

const crypto = require('crypto');
const pool = require('../config/db');
const { getPlanningEngine } = require('./planningEngine');
const { raiseAlert } = require('./alertService');
const { logEvent } = require('./eventService');
const { ACTIVE_STATUSES } = require('./requestStateMachine');

const SLOT_MINUTES = 15;
const PLAN_LOCK_KEY = 42001; // pg_advisory_xact_lock: едно преизчисляване наведнъж
const EPS = 0.001;

function hashSnapshot(snapshot) {
  return crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

async function loadSnapshot(db, now = new Date()) {
  const site = (await db.query('SELECT max_total_power_kw, building_reserve_kw FROM site_settings WHERE id = 1')).rows[0];
  if (!site) throw new Error('Липсват настройки на обекта (site_settings).');

  const points = (await db.query(
    'SELECT id, code, status, max_power_kw, current_limit_kw FROM charge_points ORDER BY id'
  )).rows.map((p) => ({
    id: p.id,
    code: p.code,
    status: p.status,
    limit_kw: Math.min(Number(p.max_power_kw), Number(p.current_limit_kw)),
  }));

  const requests = (await db.query(
    `SELECT r.id, r.charge_point_id, r.status, r.energy_kwh, r.start_at, r.deadline_at, r.created_at,
            COALESCE(s.delivered_kwh, 0) AS delivered_kwh
     FROM charging_requests r
     LEFT JOIN charging_sessions s ON s.request_id = r.id
     WHERE r.status = ANY($1)
     ORDER BY r.id`,
    [ACTIVE_STATUSES]
  )).rows.map((r) => ({
    id: r.id,
    charge_point_id: r.charge_point_id,
    status: r.status,
    remaining_kwh: Math.max(0, Number((Number(r.energy_kwh) - Number(r.delivered_kwh)).toFixed(3))),
    start_at: r.start_at.toISOString(),
    deadline_at: r.deadline_at.toISOString(),
    created_at: r.created_at.toISOString(),
  }));

  return {
    now: now.toISOString(),
    slot_minutes: SLOT_MINUTES,
    site: { available_kw: Number(site.max_total_power_kw) - Number(site.building_reserve_kw) },
    points,
    requests,
  };
}

/**
 * Проверка на инвариантите (архитектура 4.1.2, NFR-03) за ВСЕКИ интервал.
 * Връща масив с нарушения (празен = планът е допустим).
 */
function validatePlan(snapshot, result) {
  const violations = [];
  if (!result || !Array.isArray(result.allocations) || !Array.isArray(result.requests)) {
    return ['PlanResult трябва да съдържа масиви allocations и requests.'];
  }
  const points = new Map(snapshot.points.map((p) => [p.id, p]));
  const requests = new Map(snapshot.requests.map((r) => [r.id, r]));
  const slotMs = snapshot.slot_minutes * 60000;
  const perSlot = new Map();
  const perPointSlot = new Map();
  const perRequest = new Map();

  for (const a of result.allocations) {
    const power = Number(a.power_kw);
    const req = requests.get(a.request_id);
    const point = points.get(a.charge_point_id);
    const slot = new Date(a.slot_start).getTime();
    if (!req) { violations.push(`Разпределение за непозната заявка ${a.request_id}.`); continue; }
    if (!point) { violations.push(`Разпределение към непозната точка ${a.charge_point_id}.`); continue; }
    if (req.charge_point_id !== point.id) violations.push(`Заявка ${req.id} е разпределена към чужда точка ${point.id}.`);
    if (!Number.isFinite(power) || power < 0) violations.push(`Невалидна мощност ${a.power_kw} kW.`);
    if (!Number.isFinite(slot) || slot % slotMs !== 0) violations.push(`Невалиден slot_start ${a.slot_start}.`);
    if (['faulted', 'offline'].includes(point.status) && power > 0) {
      violations.push(`Мощност към неизправна/недостъпна точка ${point.code}.`);
    }
    if (slot + slotMs <= new Date(req.start_at).getTime() || slot >= new Date(req.deadline_at).getTime()) {
      if (power > 0) violations.push(`Заявка ${req.id} получава мощност извън своя прозорец.`);
    }
    perSlot.set(slot, (perSlot.get(slot) || 0) + power);
    const key = `${point.id}@${slot}`;
    perPointSlot.set(key, (perPointSlot.get(key) || 0) + power);
    perRequest.set(req.id, (perRequest.get(req.id) || 0) + power * (snapshot.slot_minutes / 60));
  }

  for (const [slot, total] of perSlot) {
    if (total > snapshot.site.available_kw + EPS) {
      violations.push(`Интервал ${new Date(slot).toISOString()}: ${total.toFixed(2)} kW > лимит ${snapshot.site.available_kw} kW.`);
    }
  }
  for (const [key, total] of perPointSlot) {
    const point = points.get(Number(key.split('@')[0]));
    if (total > point.limit_kw + EPS) violations.push(`Точка ${point.code}: ${total.toFixed(2)} kW > ${point.limit_kw} kW.`);
  }
  for (const [id, energy] of perRequest) {
    // Цял slot може да е малко повече от остатъка при частичен първи/последен интервал → толеранс 1 slot
    const req = requests.get(id);
    const point = points.get(req.charge_point_id);
    if (energy > req.remaining_kwh + point.limit_kw * (snapshot.slot_minutes / 60) + EPS) {
      violations.push(`Заявка ${id} получава повече енергия от нужната.`);
    }
  }
  return violations;
}

/**
 * Преизчислява плана. Не хвърля при грешка на engine-а: връща {ok:false, error}
 * и записва предупреждение, за да не се губи вече записаната заявка.
 * @param {{trigger: string, actorId?: number, now?: Date}} options
 */
async function recompute({ trigger, actorId = null, now = new Date() }) {
  const engine = getPlanningEngine();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [PLAN_LOCK_KEY]);

    const snapshot = await loadSnapshot(client, now);
    let result;
    try {
      result = await engine.plan(JSON.parse(JSON.stringify(snapshot))); // engine получава копие
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Planner error:', err);
      await raiseAlert({ code: 'PLANNER_ERROR', message: `Planner (${engine.name || 'unknown'}): ${err.message}`, source: 'planner' });
      return { ok: false, error: 'PLANNER_ERROR' };
    }

    const violations = validatePlan(snapshot, result);
    if (violations.length) {
      await client.query('ROLLBACK');
      await logEvent({
        event_type: 'PLAN_REJECTED',
        actor_id: actorId,
        payload: { engine: engine.name || 'unknown', trigger, violations: violations.slice(0, 5) },
      });
      await raiseAlert({
        code: 'PLANNER_INVALID_PLAN',
        message: `Планът от ${engine.name || 'engine'} е отхвърлен: ${violations.slice(0, 3).join(' ')}`,
        source: 'planner',
      });
      return { ok: false, error: 'PLANNER_INVALID_PLAN', violations };
    }

    const version = Number((await client.query('SELECT COALESCE(MAX(version), 0) + 1 AS v FROM plans')).rows[0].v);
    const plan = (await client.query(
      `INSERT INTO plans (version, engine, trigger, input_hash, created_by, metrics_json, warnings_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, version, engine, trigger, created_at, metrics_json, warnings_json`,
      [version, result.engine || engine.name || 'unknown', trigger, hashSnapshot(snapshot), actorId,
        JSON.stringify(result.metrics || {}), JSON.stringify(result.warnings || [])]
    )).rows[0];

    const allocations = result.allocations.filter((a) => Number(a.power_kw) > 0);
    if (allocations.length) {
      await client.query(
        `INSERT INTO plan_allocations (plan_id, request_id, charge_point_id, slot_start, power_kw)
         SELECT $1, * FROM UNNEST($2::int[], $3::int[], $4::timestamptz[], $5::numeric[])`,
        [plan.id, allocations.map((a) => a.request_id), allocations.map((a) => a.charge_point_id),
          allocations.map((a) => a.slot_start), allocations.map((a) => Number(a.power_kw))]
      );
    }

    const byRequest = new Map(result.requests.map((r) => [r.request_id, r]));
    const slotMs = SLOT_MINUTES * 60000;
    const currentSlot = new Date(Math.floor(now.getTime() / slotMs) * slotMs).toISOString();

    for (const req of snapshot.requests) {
      const r = byRequest.get(req.id) || { expected_kwh: 0, shortfall_kwh: req.remaining_kwh, feasibility: 'infeasible', reason: 'NOT_PLANNED' };
      await client.query(
        `UPDATE charging_requests
         SET feasibility=$1, expected_kwh=$2, shortfall_kwh=$3, plan_version=$4, updated_at=NOW()
         WHERE id=$5`,
        [r.feasibility, r.expected_kwh, r.shortfall_kwh, version, req.id]
      );

      if (req.status === 'in_progress') {
        const nowPower = allocations
          .filter((a) => a.request_id === req.id && new Date(a.slot_start).toISOString() === currentSlot)
          .reduce((s, a) => s + Number(a.power_kw), 0);
        await client.query(
          "UPDATE charging_sessions SET current_power_kw=$1, updated_at=NOW() WHERE request_id=$2 AND status='active'",
          [nowPower, req.id]
        );
      }

      // CF-17: предупреждения за неизпълними / частично изпълними / засегнати от отказ
      if (r.reason === 'POINT_UNAVAILABLE') {
        await raiseAlert({ code: 'POINT_UNAVAILABLE', request_id: req.id, charge_point_id: req.charge_point_id,
          message: `Заявка #${req.id}: зарядната точка е неизправна/недостъпна – няма разпределена мощност.`,
          dedupe_key: `POINT_UNAVAILABLE:req:${req.id}`, source: 'planner' }, client);
      } else if (r.feasibility === 'infeasible') {
        await raiseAlert({ code: 'REQUEST_INFEASIBLE', request_id: req.id, charge_point_id: req.charge_point_id,
          message: `Заявка #${req.id}: не може да се достави енергия до срока (недостиг ${r.shortfall_kwh} kWh).`,
          dedupe_key: `REQUEST_INFEASIBLE:req:${req.id}`, source: 'planner' }, client);
      } else if (r.feasibility === 'partial') {
        await raiseAlert({ code: 'REQUEST_PARTIAL', request_id: req.id, charge_point_id: req.charge_point_id,
          message: `Заявка #${req.id}: очаквани ${r.expected_kwh} kWh, недостиг ${r.shortfall_kwh} kWh до срока.`,
          dedupe_key: `REQUEST_PARTIAL:req:${req.id}`, source: 'planner' }, client);
      }
    }

    await logEvent({
      event_type: 'PLAN_RECOMPUTED',
      actor_id: actorId,
      payload: { version, engine: plan.engine, trigger, metrics: result.metrics || {} },
    }, client);
    await client.query('COMMIT');
    return {
      ok: true,
      plan: {
        id: plan.id,
        version: plan.version,
        engine: plan.engine,
        trigger: plan.trigger,
        created_at: plan.created_at,
        metrics: plan.metrics_json,
        warnings: plan.warnings_json,
      },
      requests: result.requests,
    };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('Rollback failed:', rollbackError); }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Безопасна обвивка за route-ове: грешка в планирането не проваля вече
 * записаната операция, а се връща като {ok:false} + предупреждение.
 */
async function recomputeSafely(options) {
  try {
    return await recompute(options);
  } catch (err) {
    console.error('Replan failed:', err);
    try {
      await raiseAlert({ code: 'PLANNER_ERROR', message: `Преизчисляването не успя: ${err.message}`, source: 'planner' });
    } catch (alertError) {
      console.error('Alert failed:', alertError);
    }
    return { ok: false, error: 'PLANNER_ERROR' };
  }
}

// Последната версия на плана + обобщение по интервали и по точки (за Dashboard)
async function getCurrentPlan(now = new Date()) {
  const plan = (await pool.query(
    'SELECT id, version, engine, trigger, created_at, metrics_json, warnings_json FROM plans ORDER BY version DESC LIMIT 1'
  )).rows[0];
  if (!plan) return null;

  const allocations = (await pool.query(
    `SELECT a.request_id, a.charge_point_id, cp.code AS charge_point_code, a.slot_start, a.power_kw
     FROM plan_allocations a JOIN charge_points cp ON cp.id = a.charge_point_id
     WHERE a.plan_id = $1 ORDER BY a.slot_start, a.charge_point_id`,
    [plan.id]
  )).rows.map((a) => ({ ...a, power_kw: Number(a.power_kw), slot_start: a.slot_start.toISOString() }));

  const slotMs = SLOT_MINUTES * 60000;
  const currentSlot = new Date(Math.floor(now.getTime() / slotMs) * slotMs).toISOString();
  const slots = new Map();
  for (const a of allocations) slots.set(a.slot_start, Number(((slots.get(a.slot_start) || 0) + a.power_kw).toFixed(2)));

  const current = allocations.filter((a) => a.slot_start === currentSlot);
  return {
    id: plan.id,
    version: plan.version,
    engine: plan.engine,
    trigger: plan.trigger,
    created_at: plan.created_at,
    metrics: plan.metrics_json,
    warnings: plan.warnings_json,
    slot_minutes: SLOT_MINUTES,
    current_slot: currentSlot,
    current_allocated_kw: Number(current.reduce((s, a) => s + a.power_kw, 0).toFixed(2)),
    current_by_point: current.map((a) => ({ charge_point_id: a.charge_point_id, charge_point_code: a.charge_point_code, request_id: a.request_id, power_kw: a.power_kw })),
    slots: [...slots.entries()].map(([slot_start, total_kw]) => ({ slot_start, total_kw })),
    allocations,
  };
}

module.exports = { SLOT_MINUTES, loadSnapshot, validatePlan, recompute, recomputeSafely, getCurrentPlan, hashSnapshot };
