// CF-07 / CF-08 / CF-09: REST API за заявки за зареждане.
const express = require('express');
const pool = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { validateNewRequest, maxDeliverableKwh } = require('../services/requestValidation');
const { TRANSITIONS } = require('../services/requestStateMachine');
const {
  ACTIVE_STATUSES, REQUEST_SELECT, formatRequest, isStaff, findRequest, transitionRequest, sendKnownError,
} = require('../services/requestService');
const { recomputeSafely } = require('../services/planningService');
const { logEvent } = require('../services/eventService');

const router = express.Router();
router.use(authenticate);

const UNUSABLE_POINT_STATUSES = ['faulted', 'offline'];

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Зарежда заявката и проверява достъпа: клиентът вижда само своите (FR-03, AC-02).
// За чужда заявка връщаме 404, за да не издаваме, че съществува.
async function loadVisibleRequest(req, res) {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Невалидно ID на заявка.' });
    return null;
  }
  const request = await findRequest(pool, id);
  if (!request || (!isStaff(req.user) && request.client_id !== req.user.id)) {
    res.status(404).json({ error: 'Заявката не е намерена.', code: 'NOT_FOUND' });
    return null;
  }
  return request;
}

// Изпълнява преход в транзакция, после преизчислява плана (CF-09)
async function runTransition(req, res, next, { to, reason, extraSet, before, after, trigger }) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Невалидно ID на заявка.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    if (before) {
      const stop = await before(client, id);
      if (stop) {
        await client.query('ROLLBACK');
        return res.status(stop.status).json(stop.body);
      }
    }
    await transitionRequest(client, id, to, req.user.id, reason, extraSet);
    if (after) await after(client, id);
    await client.query('COMMIT');
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('Rollback failed:', rollbackError); }
    }
    if (sendKnownError(res, err)) return undefined;
    return next(err);
  } finally {
    if (client) client.release();
  }

  try {
    const replan = await recomputeSafely({ trigger, actorId: req.user.id });
    const request = await findRequest(pool, id);
    return res.json({ request, plan: replan.ok ? replan.plan : null, replan_ok: replan.ok });
  } catch (err) {
    return next(err);
  }
}

// GET /api/requests/transitions – описание на модела (CF-07), полезно за UI и документацията
router.get('/transitions', (req, res) => {
  res.json({ transitions: TRANSITIONS, active_statuses: ACTIVE_STATUSES });
});

// GET /api/requests?status=accepted
router.get('/', async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    if (!isStaff(req.user)) {
      params.push(req.user.id);
      where.push(`r.client_id = $${params.length}`);
    }
    if (req.query.status) {
      const statuses = String(req.query.status).split(',').map((s) => s.trim());
      params.push(statuses);
      where.push(`r.status = ANY($${params.length})`);
    }
    const sql = `${REQUEST_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.created_at DESC, r.id DESC LIMIT 200`;
    const result = await pool.query(sql, params);
    res.json(result.rows.map(formatRequest));
  } catch (err) {
    next(err);
  }
});

// GET /api/requests/:id
router.get('/:id', async (req, res, next) => {
  try {
    const request = await loadVisibleRequest(req, res);
    if (request) res.json(request);
  } catch (err) {
    next(err);
  }
});

// GET /api/requests/:id/history – непроменима история на преходите
router.get('/:id/history', async (req, res, next) => {
  try {
    const request = await loadVisibleRequest(req, res);
    if (!request) return;
    const result = await pool.query(
      `SELECT h.id, h.from_status, h.to_status, h.reason, h.created_at, u.name AS actor_name
       FROM request_status_history h LEFT JOIN users u ON u.id = h.actor_id
       WHERE h.request_id = $1 ORDER BY h.id ASC`,
      [request.id]
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/requests – CF-08: нова заявка с транзакционна проверка за конфликт (алгоритъм A1)
router.post('/', async (req, res, next) => {
  const { value, errors } = validateNewRequest(req.body);
  if (errors) {
    return res.status(400).json({ error: Object.values(errors)[0], code: 'VALIDATION_ERROR', details: errors });
  }

  let client;
  let requestId;
  let point;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // 1) Заключваме кандидат-точката(ите), за да сериализираме едновременните опити
    const candidates = value.charge_point_id
      ? await client.query('SELECT * FROM charge_points WHERE id = $1 FOR UPDATE', [value.charge_point_id])
      : await client.query(
        'SELECT * FROM charge_points WHERE status <> ALL($1) ORDER BY id FOR UPDATE',
        [UNUSABLE_POINT_STATUSES]
      );

    if (value.charge_point_id && !candidates.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Зарядната точка не е намерена.', code: 'POINT_NOT_FOUND' });
    }

    // 2) Първата налична точка без припокриваща се активна резервация
    for (const candidate of candidates.rows) {
      if (UNUSABLE_POINT_STATUSES.includes(candidate.status)) continue;
      const overlap = await client.query(
        `SELECT 1 FROM charging_requests
         WHERE charge_point_id = $1 AND status = ANY($2)
           AND tstzrange(start_at, deadline_at, '[)') && tstzrange($3, $4, '[)')
         LIMIT 1`,
        [candidate.id, ACTIVE_STATUSES, value.start_at, value.deadline_at]
      );
      if (!overlap.rows.length) {
        point = candidate;
        break;
      }
    }

    if (!point) {
      await client.query('ROLLBACK');
      if (value.charge_point_id && UNUSABLE_POINT_STATUSES.includes(candidates.rows[0].status)) {
        return res.status(409).json({ error: 'Зарядната точка е неизправна или недостъпна.', code: 'POINT_UNAVAILABLE' });
      }
      return res.status(409).json({
        error: value.charge_point_id
          ? 'Зарядната точка вече е резервирана за припокриващ се интервал.'
          : 'Няма свободна зарядна точка за избрания интервал.',
        code: value.charge_point_id ? 'RESERVATION_CONFLICT' : 'NO_POINT_AVAILABLE',
      });
    }

    // 3) Запис; exclusion constraint в базата е втора защита (23P01 → 409)
    const inserted = await client.query(
      `INSERT INTO charging_requests (client_id, charge_point_id, energy_kwh, start_at, deadline_at, note)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.user.id, point.id, value.energy_kwh, value.start_at, value.deadline_at, value.note]
    );
    requestId = inserted.rows[0].id;
    await client.query(
      `INSERT INTO request_status_history (request_id, from_status, to_status, actor_id, reason)
       VALUES ($1, NULL, 'submitted', $2, 'Нова заявка')`,
      [requestId, req.user.id]
    );
    await logEvent({
      event_type: 'REQUEST_CREATED',
      request_id: requestId,
      charge_point_id: point.id,
      actor_id: req.user.id,
      payload: { energy_kwh: value.energy_kwh, start_at: value.start_at, deadline_at: value.deadline_at },
    }, client);
    await client.query('COMMIT');
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('Rollback failed:', rollbackError); }
    }
    if (sendKnownError(res, err)) return undefined;
    return next(err);
  } finally {
    if (client) client.release();
  }

  // 4) CF-09: след успешния commit – преизчисляване на плана
  try {
    const replan = await recomputeSafely({ trigger: 'request_created', actorId: req.user.id });
    const request = await findRequest(pool, requestId);
    const pointLimit = Math.min(Number(point.max_power_kw), Number(point.current_limit_kw));
    const physicalMax = maxDeliverableKwh(pointLimit, value.start_at, value.deadline_at);
    const warnings = [];
    if (physicalMax < value.energy_kwh) {
      warnings.push(`Точка ${point.code} може да достави най-много ${physicalMax} kWh в избрания интервал.`);
    }
    if (request.feasibility === 'partial' || request.feasibility === 'infeasible') {
      warnings.push(`Очаквани ${request.expected_kwh} kWh, недостиг ${request.shortfall_kwh} kWh до крайния срок. Нужно е решение на оператор.`);
    }
    if (!replan.ok) warnings.push('Планът не беше преизчислен – вижте предупрежденията.');

    return res.status(201).json({
      request,
      status: request.status,
      expected: {
        feasibility: request.feasibility,
        expected_kwh: request.expected_kwh,
        shortfall_kwh: request.shortfall_kwh,
      },
      plan: replan.ok ? replan.plan : null,
      warnings,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/requests/:id/accept {accept_partial?} – FR-16: частично изпълнима само с изрично решение
router.post('/:id/accept', authorize('operator', 'tech_admin'), (req, res, next) => {
  const acceptPartial = req.body?.accept_partial === true;
  return runTransition(req, res, next, {
    to: 'accepted',
    reason: acceptPartial ? 'Приета като частично изпълнима' : 'Приета',
    extraSet: { partial_accepted: acceptPartial },
    trigger: 'request_accepted',
    before: async (client, id) => {
      const row = (await client.query('SELECT status, feasibility, shortfall_kwh FROM charging_requests WHERE id=$1', [id])).rows[0];
      if (row && row.status === 'submitted' && ['partial', 'infeasible'].includes(row.feasibility) && !acceptPartial) {
        return {
          status: 409,
          body: {
            error: `Заявката е ${row.feasibility === 'partial' ? 'частично изпълнима' : 'неизпълнима'} (недостиг ${Number(row.shortfall_kwh)} kWh). Потвърдете с accept_partial: true.`,
            code: 'PARTIAL_REQUIRES_CONFIRMATION',
            details: { feasibility: row.feasibility, shortfall_kwh: Number(row.shortfall_kwh) },
          },
        };
      }
      return null;
    },
  });
});

// POST /api/requests/:id/reject {reason?}
router.post('/:id/reject', authorize('operator', 'tech_admin'), (req, res, next) => runTransition(req, res, next, {
  to: 'rejected', reason: req.body?.reason || 'Отказана от оператор', trigger: 'request_rejected',
}));

// POST /api/requests/:id/cancel – клиент (само своя) или оператор; FR-19 освобождава точката
router.post('/:id/cancel', async (req, res, next) => {
  try {
    const request = await loadVisibleRequest(req, res);
    if (!request) return undefined;
    return runTransition(req, res, next, {
      to: 'cancelled', reason: req.body?.reason || 'Отменена', trigger: 'request_cancelled',
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/requests/:id/start – CF-09: приета заявка → в изпълнение + нова сесия
router.post('/:id/start', authorize('operator', 'tech_admin'), (req, res, next) => runTransition(req, res, next, {
  to: 'in_progress',
  reason: 'Стартирана сесия',
  trigger: 'session_started',
  before: async (client, id) => {
    const row = (await client.query(
      `SELECT r.status, cp.status AS point_status FROM charging_requests r
       JOIN charge_points cp ON cp.id = r.charge_point_id WHERE r.id = $1 FOR UPDATE OF cp`, [id]
    )).rows[0];
    if (row && row.status === 'accepted' && UNUSABLE_POINT_STATUSES.includes(row.point_status)) {
      return { status: 409, body: { error: 'Зарядната точка е неизправна или недостъпна.', code: 'POINT_UNAVAILABLE' } };
    }
    return null;
  },
  after: async (client, id) => {
    const request = (await client.query('SELECT charge_point_id FROM charging_requests WHERE id=$1', [id])).rows[0];
    const tariff = (await client.query('SELECT price_per_kwh FROM tariff_settings WHERE id = 1')).rows[0];
    await client.query(
      `INSERT INTO charging_sessions (request_id, charge_point_id, tariff_per_kwh) VALUES ($1,$2,$3)`,
      [id, request.charge_point_id, tariff ? tariff.price_per_kwh : 0]
    );
    await client.query("UPDATE charge_points SET status='charging', updated_at=NOW() WHERE id=$1", [request.charge_point_id]);
  },
}));

module.exports = router;
module.exports.runTransition = runTransition;
