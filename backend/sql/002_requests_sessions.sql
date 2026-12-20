-- ChargeFlow – модул „Заявки, сесии, план, предупреждения, отчети“ (Виктор, CF-07/08/09/17/18)
-- Изпълнява се СЛЕД sql/schema.sql (зависи от users и charge_points).
-- Идемпотентен е: IF NOT EXISTS / ON CONFLICT DO NOTHING, не изтрива данни.
-- Всички времена са TIMESTAMPTZ (UTC); мощност в kW, енергия в kWh.

-- btree_gist позволява "charge_point_id WITH =" в exclusion constraint (trusted extension в PG13+)
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CF-07: заявка за зареждане и нейният статус (FR-13…FR-19)
CREATE TABLE IF NOT EXISTS charging_requests (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    charge_point_id INTEGER NOT NULL REFERENCES charge_points(id) ON DELETE RESTRICT,
    energy_kwh NUMERIC(10, 3) NOT NULL CHECK (energy_kwh > 0),
    start_at TIMESTAMPTZ NOT NULL,
    deadline_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted', 'accepted', 'in_progress', 'completed',
                          'rejected', 'interrupted', 'cancelled')),
    -- Резултат от последното планиране (CF-09)
    feasibility VARCHAR(20) NOT NULL DEFAULT 'unknown'
        CHECK (feasibility IN ('unknown', 'feasible', 'partial', 'infeasible')),
    expected_kwh NUMERIC(10, 3),
    shortfall_kwh NUMERIC(10, 3),
    plan_version INTEGER,
    -- FR-16: операторът изрично приема частично изпълнима заявка
    partial_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    note VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (deadline_at > start_at)
);

-- CF-08 / FR-17 / NFR-04: втора линия на защита срещу двойно резервиране.
-- Дори ако две транзакции минат проверката едновременно, PostgreSQL отхвърля
-- втората (SQLSTATE 23P01), когато интервалите на една точка се припокриват.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'charging_requests_no_overlap') THEN
        ALTER TABLE charging_requests
            ADD CONSTRAINT charging_requests_no_overlap
            EXCLUDE USING gist (
                charge_point_id WITH =,
                tstzrange(start_at, deadline_at, '[)') WITH &&
            ) WHERE (status IN ('submitted', 'accepted', 'in_progress'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_charging_requests_client ON charging_requests(client_id);
CREATE INDEX IF NOT EXISTS idx_charging_requests_status ON charging_requests(status);

-- CF-07 / NFR-07: непроменима история на преходите (append-only)
CREATE TABLE IF NOT EXISTS request_status_history (
    id SERIAL PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES charging_requests(id) ON DELETE CASCADE,
    from_status VARCHAR(20),
    to_status VARCHAR(20) NOT NULL,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reason VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_request_history_request ON request_status_history(request_id);

-- CF-09: сесия = реалното (симулирано) изпълнение на приета заявка
CREATE TABLE IF NOT EXISTS charging_sessions (
    id SERIAL PRIMARY KEY,
    request_id INTEGER NOT NULL UNIQUE REFERENCES charging_requests(id) ON DELETE CASCADE,
    charge_point_id INTEGER NOT NULL REFERENCES charge_points(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'completed', 'interrupted')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    delivered_kwh NUMERIC(10, 3) NOT NULL DEFAULT 0 CHECK (delivered_kwh >= 0),
    current_power_kw NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (current_power_kw >= 0),
    -- CF-18: тарифата се фиксира при старт → отчетът е възпроизводим
    tariff_per_kwh NUMERIC(10, 4) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- CF-09: неизменими версии на плана (Planner на Манол пише тук чрез planningService)
CREATE TABLE IF NOT EXISTS plans (
    id SERIAL PRIMARY KEY,
    version INTEGER NOT NULL UNIQUE,
    engine VARCHAR(100) NOT NULL,
    trigger VARCHAR(50) NOT NULL,
    input_hash CHAR(64) NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_allocations (
    id SERIAL PRIMARY KEY,
    plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    request_id INTEGER NOT NULL REFERENCES charging_requests(id) ON DELETE CASCADE,
    charge_point_id INTEGER NOT NULL REFERENCES charge_points(id) ON DELETE CASCADE,
    slot_start TIMESTAMPTZ NOT NULL,
    power_kw NUMERIC(10, 2) NOT NULL CHECK (power_kw >= 0),
    UNIQUE (plan_id, request_id, slot_start)
);
CREATE INDEX IF NOT EXISTS idx_plan_allocations_plan ON plan_allocations(plan_id, slot_start);

-- CF-17: предупреждения (FR-43…FR-45): време, засегнат обект, причина, статус на преглед
CREATE TABLE IF NOT EXISTS alerts (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) NOT NULL,
    severity VARCHAR(10) NOT NULL DEFAULT 'warning'
        CHECK (severity IN ('info', 'warning', 'critical')),
    message VARCHAR(500) NOT NULL,
    request_id INTEGER REFERENCES charging_requests(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES charging_sessions(id) ON DELETE CASCADE,
    charge_point_id INTEGER REFERENCES charge_points(id) ON DELETE CASCADE,
    source VARCHAR(30) NOT NULL DEFAULT 'system',
    -- защита от дублиране: едно непрочетено предупреждение на ключ
    dedupe_key VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ,
    read_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_alerts_open_dedupe
    ON alerts(dedupe_key) WHERE read_at IS NULL AND dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_alerts_read ON alerts(read_at, created_at DESC);

-- CF-18: една фиксирана ориентировъчна тарифа (U3 в архитектурата), само ред id = 1
CREATE TABLE IF NOT EXISTS tariff_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    price_per_kwh NUMERIC(10, 4) NOT NULL CHECK (price_per_kwh >= 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'EUR',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO tariff_settings (id, price_per_kwh, currency)
VALUES (1, 0.30, 'EUR')
ON CONFLICT (id) DO NOTHING;

-- CF-17: общ дневник на събитията (история на мониторинга, NFR-07). Само добавяне, без промяна.
CREATE TABLE IF NOT EXISTS events (
    id BIGSERIAL PRIMARY KEY,
    event_type VARCHAR(50) NOT NULL,
    request_id INTEGER REFERENCES charging_requests(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES charging_sessions(id) ON DELETE CASCADE,
    charge_point_id INTEGER REFERENCES charge_points(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_events_type ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_events_point ON events(charge_point_id);

-- Промените по колонките идват и от модула на Маско (PATCH /api/charge-points/:id/status,
-- /api/power/...). Тригерът ги записва, без да се пипа неговият код.
CREATE OR REPLACE FUNCTION log_charge_point_change() RETURNS trigger AS $$
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        INSERT INTO events (event_type, charge_point_id, payload)
        VALUES ('POINT_STATUS_CHANGED', NEW.id,
                jsonb_build_object('code', NEW.code, 'from', OLD.status, 'to', NEW.status));
    END IF;
    IF NEW.current_limit_kw IS DISTINCT FROM OLD.current_limit_kw THEN
        INSERT INTO events (event_type, charge_point_id, payload)
        VALUES ('POINT_LIMIT_CHANGED', NEW.id,
                jsonb_build_object('code', NEW.code, 'from_kw', OLD.current_limit_kw, 'to_kw', NEW.current_limit_kw));
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_charge_point_events ON charge_points;
CREATE TRIGGER trg_charge_point_events
    AFTER UPDATE ON charge_points
    FOR EACH ROW EXECUTE FUNCTION log_charge_point_change();
