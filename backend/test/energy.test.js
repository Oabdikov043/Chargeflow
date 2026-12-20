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

test('CF-18: статистика за мощността – план, измервания, средна мощност', () => {
  const { powerStats } = require('../services/energy');
  const s = powerStats({
    siteLimitKw: 30,
    allocations: [
      { slot_start: 't1', charge_point_id: 1, charge_point_code: 'CP-01', power_kw: 11 },
      { slot_start: 't1', charge_point_id: 2, charge_point_code: 'CP-02', power_kw: 11 },
      { slot_start: 't1', charge_point_id: 3, charge_point_code: 'CP-03', power_kw: 8 },
      { slot_start: 't2', charge_point_id: 1, charge_point_code: 'CP-01', power_kw: 10 },
    ],
    measurements: [{ power_kw: 11 }, { power_kw: 7 }, { power_kw: null }],
    sessions: [{ delivered_kwh: 11, duration_hours: 2 }, { delivered_kwh: 5, duration_hours: 0.5 }],
  });
  assert.equal(s.planned_peak_kw, 30); // t1: 11+11+8
  assert.equal(s.planned_avg_kw, 20); // (30+10)/2
  assert.equal(s.planned_peak_utilization_pct, 100);
  assert.equal(s.measured_peak_kw, 11);
  assert.equal(s.measured_avg_kw, 9);
  assert.equal(s.measured_samples, 2);
  assert.equal(s.avg_charging_power_kw, 6.4); // 16 kWh / 2.5 h
  assert.deepEqual(s.by_point[0], { charge_point_id: 1, charge_point_code: 'CP-01', peak_kw: 11, planned_kwh: 5.25 });
});

test('CF-18: без данни няма измислени стойности', () => {
  const { powerStats } = require('../services/energy');
  const s = powerStats({ siteLimitKw: 30 });
  assert.equal(s.planned_peak_kw, 0);
  assert.equal(s.measured_peak_kw, null);
  assert.equal(s.avg_charging_power_kw, null);
  assert.deepEqual(s.by_point, []);
});

test('CF-18: средната мощност не надвишава лимита на колонката при кратка сесия', () => {
  const { powerStats } = require('../services/energy');
  // 8 kWh за ~3,6 s би дало 8000 kW – невъзможно за 11 kW колонка
  const s = powerStats({ sessions: [{ delivered_kwh: 8, duration_hours: 0.001, point_limit_kw: 11 }] });
  assert.equal(s.avg_charging_power_kw, 11);
  // нормална сесия: 11 kWh за 2 h на 11 kW колонка = 5,5 kW
  assert.equal(powerStats({ sessions: [{ delivered_kwh: 11, duration_hours: 2, point_limit_kw: 11 }] }).avg_charging_power_kw, 5.5);
});
