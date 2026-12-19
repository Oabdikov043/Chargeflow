# ChargeFlow – Masko Backend Module (Express + PostgreSQL)

Ready for review/PR as the **site/auth/charger/power configuration module**. Does not include Planner, OCPP, sessions or reports from other contributors.

## Run locally
1. `npm install`
2. `cp .env.example .env`; set real local `DB_PASSWORD` and strong random `JWT_SECRET` (>=32 chars). Do not commit `.env`.
3. Create database `chargeflow` in PostgreSQL (or modify `DB_NAME`).
4. Execute `sql/schema.sql` on a **fresh** database. Existing DB data is **not overwritten**; seed changes need manual migration if DB already exists.
5. `npm run dev`; `GET http://localhost:5000/api/health`.
6. `npm test` and `npm run dev` in separate terminals as needed.

Create initial tech_admin for DEMO ONLY: register through `/api/auth/register`, then in local PostgreSQL run `UPDATE users SET role='tech_admin' WHERE email='your-test-email@example.com';` and log in again. Do not expose this SQL operation in public API.

Endpoints and business rules: see `docs/INTEGRATION.md`.

## Known limitations and testing
- No production deployment security review, session revocation, per-site multi tenancy, or rate limiting.
- No backend code from Viktor/Manol/Dimitar in this archive.
- Requires real PostgreSQL and API smoke/integration tests before marking AC requirements complete.
- The seeded dataset is 5 AC Type 2 stations, max 11 kW each, 30 kW site budget; Planner must enforce instantaneous allocation.
- No claim is made that the unintegrated endpoint changes automatically run Planner.
