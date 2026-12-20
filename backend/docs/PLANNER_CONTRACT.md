# Договор с Planner-а (CF-09 ↔ CF-11/CF-12)

Целта: алгоритъмът на Манол да се включи **без промяна** в кода на заявките и сесиите.

## Как се включва

Създай `backend/planning/index.js` (папката е изцяло на Манол):

```js
module.exports = {
  name: 'manol-v1',
  plan(snapshot) {
    // ... чиста функция, без база, без HTTP
    return { engine: 'manol-v1', allocations, requests, metrics, warnings };
  },
};
```

`services/planningEngine.js` го намира автоматично. Алтернатива: `PLANNER_MODULE=./path/to/engine.js` в `.env`.
Ако модулът липсва, се използва временният `services/baselinePlanner.js` (EDF). Текущият engine се вижда в `GET /api/plans/current` → `engine_loaded`.

## Вход: `snapshot`

```json
{
  "now": "2026-12-20T10:00:00.000Z",
  "slot_minutes": 15,
  "site": { "available_kw": 30 },
  "points": [{ "id": 1, "code": "CP-01", "status": "available", "limit_kw": 11 }],
  "requests": [{
    "id": 7, "charge_point_id": 1, "status": "accepted",
    "remaining_kwh": 18.5,
    "start_at": "2026-12-20T10:00:00.000Z",
    "deadline_at": "2026-12-20T14:00:00.000Z",
    "created_at": "2026-12-20T09:55:00.000Z"
  }]
}
```

- `available_kw` = `max_total_power_kw − building_reserve_kw` (от модула на Маско).
- `limit_kw` = `min(max_power_kw, current_limit_kw)`.
- `requests` съдържа само активните заявки (`submitted`, `accepted`, `in_progress`); `remaining_kwh` вече е намалена с доставената енергия от сесията.
- Една точка обслужва най-много една заявка в даден момент (гарантирано от резервирането, CF-08).

## Изход: `PlanResult`

```json
{
  "engine": "manol-v1",
  "allocations": [{ "request_id": 7, "charge_point_id": 1, "slot_start": "2026-12-20T10:00:00.000Z", "power_kw": 11 }],
  "requests": [{ "request_id": 7, "expected_kwh": 18.5, "shortfall_kwh": 0, "feasibility": "feasible", "reason": null }],
  "metrics": { "completed_requests": 1, "undelivered_kwh": 0, "idle_kw_with_demand": 0, "cost": null },
  "warnings": []
}
```

- `slot_start` е подравнен на 15 минути (UTC).
- `feasibility`: `feasible` | `partial` | `infeasible`; `reason` – напр. `INSUFFICIENT_CAPACITY`, `POINT_UNAVAILABLE`.

## Какво проверява `planningService` преди запис (NFR-03)

`validatePlan()` отхвърля плана (не се записва, създава се предупреждение `PLANNER_INVALID_PLAN`), ако:
- сумата в някой интервал > `site.available_kw`;
- мощност на точка > `limit_kw`;
- мощност към `faulted`/`offline` точка;
- мощност извън `[start_at, deadline_at)` на заявката, към чужда точка или отрицателна;
- заявка получава видимо повече енергия от нужната.

## Кога се извиква

След успешен commit при: нова заявка, приемане, отказ, отмяна, старт, приключване и прекъсване на сесия, и ръчно чрез `POST /api/plans/recompute` (напр. след `replan_required: true` от `/api/site` или `/api/power`). Едновременните преизчислявания се сериализират с `pg_advisory_xact_lock`.

Тест за Манол: `test/planner.test.js` показва как се подменя engine-ът със `setPlanningEngine()` и как се проверяват AC-03/AC-05/AC-06.
