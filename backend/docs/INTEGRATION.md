# ChargeFlow – contract for integration (Masko module)

## Boundary / ownership
This package implements **Identity/Access, Site, Charge Points and configured power ceilings** only.
It does NOT implement Requests, Sessions, Planner, Simulation, OCPP or Reports. They must be integrated from the other team branches; do not present them as finished here.

## Authentication
`POST /api/auth/register` `{name,email,password}` -> `{token,user}` (`client` role)
`POST /api/auth/login` `{email,password}` -> `{token,user}`
`GET /api/auth/me` -> user, requires `Authorization: Bearer <JWT>`
Roles in this repository: `client`, `operator`, `tech_admin`. The SRS term "technical administrator" corresponds to `tech_admin`. Role is loaded from PostgreSQL on each authenticated request.

## Site
`GET /api/site` -> `max_total_power_kw`, `building_reserve_kw`, `available_for_ev_kw`.
`PUT /api/site` requires `tech_admin` and `{name,address,max_total_power_kw,building_reserve_kw,default_point_limit_kw,reason?}`.
Response `replan_required: true` means **Planner integration must trigger recomputation**. It does NOT mean recomputation already happened.

## Charge points
`GET /api/charge-points` -> array. Fields include `id,code,location,connector_type,max_power_kw,current_limit_kw,status`.
`POST /api/charge-points` and `PUT /api/charge-points/:id` require `tech_admin`.
`PATCH /api/charge-points/:id/status` allows `operator` and `tech_admin`.

## Power
`GET /api/power/summary` requires `operator` or `tech_admin`.
`PATCH /api/power/charge-points/:id/limit` requires **tech_admin**; input `{limit_kw,reason?}`; output `{charge_point,replan_required}`.
`GET /api/power/logs` requires `operator` or `tech_admin`.

**Important semantics**: `current_limit_kw` is a PER-POINT configured upper bound, **not an instantaneous allocation**. Sum of these upper bounds may exceed the site's shared capacity. The Planner must enforce *for every 15 minute interval*: `sum(actual_allocated_kw) <= available_for_ev_kw`, and `actual_allocated_kw[i] <= min(max_power_kw[i], current_limit_kw[i])`. Faulted/offline points get 0. No Planner is included in this archive.

The legacy response field `assigned_limits_kw` means sum of ceilings, NOT delivered power. `free_power_kw` is `null` because the actual plan is not known to this module.

## Frontend integration
Base URL default `http://localhost:5000/api`, frontend `VITE_API_URL=http://localhost:5000/api`.
Send `Authorization: Bearer ${token}` with each protected request; `credentials: include` alone is not enough for JWT. Backend errors currently use `{error: "..."}`; frontend should use `error.message ?? error.error`.

## Merge considerations
- Compare schema and API names with Viktor/Manol/Dimitar branches before merging.
- Do not copy/overwrite their routes. Preserve their server route registrations.
- `replan_required` is a signal only; wire it to Planner when integrated.
- Do not claim AC-03/04/05/09/11 passed until end-to-end tests pass.
