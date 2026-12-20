# ChargeFlow – модул „Заявки и сесии“ (Виктор: CF-07, CF-08, CF-09, CF-17, CF-18)

Използва автентикацията на Маско (`middleware/auth.js`, `Authorization: Bearer <JWT>`).
Грешките са `{ error, code?, details? }`. Кодове: 400 невалидни данни, 401 без токен, 403 няма роля, 404 няма/чужд ресурс, 409 конфликт/недопустим преход.

## Инсталация на базата

```bash
psql -d chargeflow -f sql/schema.sql              # модулът на Маско
psql -d chargeflow -f sql/002_requests_sessions.sql  # този модул (идемпотентен)
npm test   # unit + интеграционни тестове (нужна е PostgreSQL база от .env)
```

Таблици: `charging_requests`, `request_status_history`, `charging_sessions`, `plans`, `plan_allocations`, `alerts`, `tariff_settings`.

## CF-07: състояния и преходи (FR-18)

```
submitted ──accept──▶ accepted ──start──▶ in_progress ──complete──▶ completed
    │                    │                     └──interrupt──▶ interrupted
    ├──reject──▶ rejected ◀──reject──┤
    └──cancel──▶ cancelled ◀──cancel─┘
```

Крайни: `completed`, `rejected`, `interrupted`, `cancelled`. Всеки друг преход → **409 `INVALID_TRANSITION`**.
Всяка промяна се записва в `request_status_history` (кой, кога, от → към, причина). `GET /api/requests/transitions` връща таблицата.

## CF-08: заявки

| Метод | Път | Роля | Описание |
|---|---|---|---|
| GET | `/api/requests?status=` | всички | клиентът вижда само своите |
| GET | `/api/requests/:id` | собственик / оператор | чужда → 404 |
| GET | `/api/requests/:id/history` | собственик / оператор | история на преходите |
| POST | `/api/requests` | всички влезли | `{energy_kwh, deadline_at, start_at?, charge_point_id?, note?}` |
| POST | `/api/requests/:id/accept` | operator, tech_admin | `{accept_partial?}` – частично изпълнима иска `true` (FR-16) |
| POST | `/api/requests/:id/reject` | operator, tech_admin | `{reason?}` |
| POST | `/api/requests/:id/cancel` | собственик / оператор | освобождава точката (FR-19) |
| POST | `/api/requests/:id/start` | operator, tech_admin | `accepted → in_progress`, създава сесия |

Валидация: енергия 0 < E ≤ 150 kWh; срок > начало и в бъдещето; прозорец ≤ 72 h; начало ≤ 14 дни напред; точката да не е `faulted/offline` (409 `POINT_UNAVAILABLE`).

**Конфликти (FR-17, NFR-04, AC-07)** – две нива:
1. В транзакция: `SELECT … FOR UPDATE` върху точката → проверка за припокриване → `INSERT`. Паралелните опити чакат реда и виждат първия запис → 409 `RESERVATION_CONFLICT`.
2. В базата: `EXCLUDE USING gist (charge_point_id WITH =, tstzrange(start_at, deadline_at) WITH &&) WHERE активна` → дори при грешка в кода PostgreSQL отказва (SQLSTATE 23P01 → 409).

Без `charge_point_id` се избира първата свободна точка; ако няма → 409 `NO_POINT_AVAILABLE`.

Отговор на `POST /api/requests` (201):
```json
{ "request": {...}, "status": "submitted",
  "expected": { "feasibility": "partial", "expected_kwh": 11, "shortfall_kwh": 29 },
  "plan": { "version": 12, "engine": "baseline-edf-v1", "metrics": {...} },
  "warnings": ["Очаквани 11 kWh, недостиг 29 kWh до крайния срок. Нужно е решение на оператор."] }
```

## CF-09: планиране и сесии

| Метод | Път | Роля |
|---|---|---|
| GET | `/api/plans/current` | operator, tech_admin – последна версия, интервали, текущо разпределение по точки |
| POST | `/api/plans/recompute` | operator, tech_admin – след `replan_required` от `/api/site` / `/api/power` |
| GET | `/api/sessions?status=` , `/api/sessions/:id` | клиентът – само своите |
| PATCH | `/api/sessions/:id/progress` | operator, tech_admin – `{delivered_kwh, current_power_kw?}`; за симулатора; енергията само расте |
| POST | `/api/sessions/:id/complete` | operator, tech_admin |
| POST | `/api/sessions/:id/interrupt` | operator, tech_admin – `{reason}`, създава предупреждение |

Мястото за алгоритъма на Манол: виж `docs/PLANNER_CONTRACT.md`.

## CF-17: предупреждения

| Метод | Път | Роля |
|---|---|---|
| GET | `/api/alerts?unread=true` | всички (клиентът – само за своите заявки) |
| GET | `/api/alerts/summary` | operator, tech_admin |
| POST | `/api/alerts` | operator, tech_admin – за OCPP gateway: `{code, message?, charge_point_id?, session_id?, request_id?, dedupe_key?}` |
| POST | `/api/alerts/:id/read` | operator, tech_admin → 204 |

Кодове: `REQUEST_INFEASIBLE`, `REQUEST_PARTIAL`, `POINT_UNAVAILABLE`, `SESSION_INTERRUPTED`, `PLANNER_INVALID_PLAN`, `PLANNER_ERROR`, `OCPP_DISCONNECTED`, `OCPP_PROFILE_REJECTED`, `OCPP_TIMEOUT`, `CUSTOM`.
Без дубликати: едно непрочетено предупреждение на `dedupe_key` (частичен уникален индекс).

### Дневник на събитията (история на мониторинга)

| Метод | Път | Роля |
|---|---|---|
| GET | `/api/events?type=A,B&request_id=&session_id=&charge_point_id=&limit=50` | operator, tech_admin (limit ≤ 500) |
| GET | `/api/events/types` | operator, tech_admin |

Таблица `events` (append-only). Типове: `REQUEST_CREATED`, `REQUEST_STATUS_CHANGED`, `SESSION_PROGRESS`, `PLAN_RECOMPUTED`, `PLAN_REJECTED`, `ALERT_RAISED`, `POINT_STATUS_CHANGED`, `POINT_LIMIT_CHANGED`.
Промените по колонките се записват от тригер в базата (`trg_charge_point_events`), затова не се пипа модулът на Маско.

## CF-18: енергия и разходи

| Метод | Път | Роля |
|---|---|---|
| GET | `/api/reports/summary?from=YYYY-MM-DD&to=&charge_point_id=` | operator, tech_admin |
| GET / PUT | `/api/reports/tariff` | GET всички, PUT само tech_admin – `{price_per_kwh}` |

- Енергия: `E = Σ p(t) · 0,25 h` (`services/energy.js`).
- Разход: `kWh × тарифа`, закръглен до 0,01. Тарифата се фиксира в сесията при старт → старите отчети не се променят.
- Използван капацитет: `Σ доставено / Σ (лимит на точката × продължителност)`.
- Мощност (`power` в отчета): планиран пик и средна мощност (от последния план), измерен пик и средна мощност (от `SESSION_PROGRESS` събитията), средна мощност на зареждане (kWh / часове, ограничена до лимита на колонката) и пик по колонки.
- Без плащания и фактуриране (FR-47).

## Frontend

`frontend/src/services/chargeflowApi.js` – готови функции за всички endpoint-и от този модул (заявки, сесии, план, предупреждения, отчети, събития).
Ползва същия JWT като Login-а: `sessionStorage["chargeflow_token"]`, и `VITE_API_URL=http://localhost:5000/api`.
Екраните Requests, Sessions, Reports и Dashboard не са променени в този branch – собствениците им ги свързват с тези функции.
