// CF-18: kWh и цена по фиксирана тарифа срещу ръчно изчислени примери (AC-11)
const test = require('node:test');
const assert = require('node:assert/strict');
const { energyFromIntervals, energyCost, capacityUtilization, summarizeSessions } = require('../services/energy');

test('E = Σ p·0.25h', () => {
  assert.equal(energyFromIntervals([11, 11, 11, 11]), 11); // 1 час на 11 kW
  assert.equal(energyFromIntervals([7.4, 3.7, 0]), 2.775);
  assert.equal(energyFromIntervals([]), 0);
  assert.throws(() => energyFromIntervals([5, -1]), RangeError);
});

test('цена = kWh × тарифа, закръглена до 0.01', () => {
  assert.equal(energyCost(20, 0.3), 6);
  assert.equal(energyCost(18.5, 0.3), 5.55);
  assert.equal(energyCost(2.775, 0.3), 0.83); // 0.8325 → 0.83
  assert.equal(energyCost(0, 0.3), 0);
  assert.throws(() => energyCost(-1, 0.3), RangeError);
});

test('използван капацитет, претеглен по продължителност', () => {
  // 11 kWh за 2 h на 11 kW точка = 50 %; 11 kWh за 1 h = 100 % → (22)/(33) = 66.7 %
  assert.equal(capacityUtilization([
    { delivered_kwh: 11, point_limit_kw: 11, duration_hours: 2 },
    { delivered_kwh: 11, point_limit_kw: 11, duration_hours: 1 },
  ]), 66.7);
  assert.equal(capacityUtilization([]), null);
});

test('известен сценарий: три сесии, тарифа 0.30 EUR/kWh', () => {
  const s = summarizeSessions([
    { status: 'completed', delivered_kwh: 20, tariff_per_kwh: 0.3, started_at: '2026-12-18T08:00:00Z', point_limit_kw: 11, duration_hours: 2 },
    { status: 'completed', delivered_kwh: 18.5, tariff_per_kwh: 0.3, started_at: '2026-12-18T12:00:00Z', point_limit_kw: 11, duration_hours: 2 },
    { status: 'interrupted', delivered_kwh: 5, tariff_per_kwh: 0.3, started_at: '2026-12-19T09:00:00Z', point_limit_kw: 11, duration_hours: 1 },
  ]);
  assert.equal(s.total_energy_kwh, 43.5);
  assert.equal(s.estimated_cost, 13.05); // 6.00 + 5.55 + 1.50
  assert.equal(s.completed_sessions, 2);
  assert.equal(s.sessions_count, 3);
  assert.deepEqual(s.by_day.map((d) => [d.date, d.energy_kwh, d.cost]), [
    ['2026-12-18', 38.5, 11.55],
    ['2026-12-19', 5, 1.5],
  ]);
  assert.equal(s.utilization_pct, 79.1); // 43.5 / 55
});
