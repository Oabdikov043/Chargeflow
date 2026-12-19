-- Потребители и роли
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'client'
        CHECK (role IN ('client', 'operator', 'tech_admin')),
    created_at TIMESTAMP DEFAULT NOW()
);

-- Настройки на сградата (само 1 ред с id = 1)
CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    name VARCHAR(150) NOT NULL,
    address VARCHAR(255),
    max_total_power_kw NUMERIC(10, 2) NOT NULL CHECK (max_total_power_kw > 0),
    building_reserve_kw NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (building_reserve_kw >= 0),
    default_point_limit_kw NUMERIC(10, 2) NOT NULL DEFAULT 11 CHECK (default_point_limit_kw > 0),
    updated_at TIMESTAMP DEFAULT NOW(),
    CHECK (building_reserve_kw < max_total_power_kw)
);

-- Зарядни точки в сградата
CREATE TABLE IF NOT EXISTS charge_points (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    location VARCHAR(100) NOT NULL,
    connector_type VARCHAR(30) NOT NULL DEFAULT 'Type 2',
    max_power_kw NUMERIC(10, 2) NOT NULL CHECK (max_power_kw > 0),
    current_limit_kw NUMERIC(10, 2) NOT NULL CHECK (current_limit_kw >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'charging', 'faulted', 'offline')),
    updated_at TIMESTAMP DEFAULT NOW(),
    CHECK (current_limit_kw <= max_power_kw)
);

-- История на промените в лимитите (charge_point_id = NULL означава промяна на обекта)
CREATE TABLE IF NOT EXISTS power_limit_logs (
    id SERIAL PRIMARY KEY,
    charge_point_id INTEGER REFERENCES charge_points(id) ON DELETE CASCADE,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    old_limit_kw NUMERIC(10, 2),
    new_limit_kw NUMERIC(10, 2) NOT NULL,
    reason VARCHAR(255),
    created_at TIMESTAMP DEFAULT NOW()
);

-- Демонстрационни начални данни за AC-03 / AC-05: пет AC точки × 11 kW,
-- общ EV бюджет 30 kW. Сумата на индивидуалните тавани може да е 55 kW;
-- Planner трябва да гарантира <= 30 kW едновременно, а при промяна <= 20 kW.
-- ON CONFLICT DO NOTHING: НЕ променя автоматично съществуващи данни.
INSERT INTO site_settings (id, name, address, max_total_power_kw, building_reserve_kw, default_point_limit_kw)
VALUES (1, 'ChargeFlow Demo Site', 'Sofia, Bulgaria', 30, 0, 11)
ON CONFLICT (id) DO NOTHING;

INSERT INTO charge_points (code, location, connector_type, max_power_kw, current_limit_kw, status)
VALUES
    ('CP-01', 'Zone A / Place 1', 'Type 2', 11, 11, 'available'),
    ('CP-02', 'Zone A / Place 2', 'Type 2', 11, 11, 'available'),
    ('CP-03', 'Zone A / Place 3', 'Type 2', 11, 11, 'available'),
    ('CP-04', 'Zone B / Place 4', 'Type 2', 11, 11, 'available'),
    ('CP-05', 'Zone B / Place 5', 'Type 2', 11, 11, 'available')
ON CONFLICT (code) DO NOTHING;
