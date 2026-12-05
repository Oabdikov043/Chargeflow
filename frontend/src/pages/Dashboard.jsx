
import React from "react";
import "./Dashboard.css";

const sites = [
  {
    id: 1,
    name: "Sofia - Center",
    limitKw: 100,
    allocatedKw: 56,
  },
  {
    id: 2,
    name: "Sofia - North",
    limitKw: 30,
    allocatedKw: 0,
  },
  {
    id: 3,
    name: "Sofia - West",
    limitKw: 120,
    allocatedKw: 0,
  },
];

const chargers = [
  {
    id: 1,
    name: "Charger AC-01",
    site: "Sofia - Center",
    maxPowerKw: 22,
    allocatedKw: 11,
    status: "Charging",
  },
  {
    id: 2,
    name: "Charger DC-01",
    site: "Sofia - Center",
    maxPowerKw: 50,
    allocatedKw: 45,
    status: "Charging",
  },
  {
    id: 3,
    name: "Charger AC-02",
    site: "Sofia - North",
    maxPowerKw: 11,
    allocatedKw: 0,
    status: "Available",
  },
  {
    id: 4,
    name: "Charger DC-02",
    site: "Sofia - West",
    maxPowerKw: 150,
    allocatedKw: 0,
    status: "Faulted",
  },
];

const powerHistory = [
  { time: "08:00", power: 12 },
  { time: "09:00", power: 18 },
  { time: "10:00", power: 24 },
  { time: "11:00", power: 32 },
  { time: "12:00", power: 40 },
  { time: "13:00", power: 52 },
  { time: "14:00", power: 56 },
];

export default function Dashboard() {
  const totalChargers = chargers.length;

  const activeSessions = chargers.filter(
    (charger) => charger.status === "Charging"
  ).length;

  const allocatedPower = chargers.reduce(
    (sum, charger) => sum + charger.allocatedKw,
    0
  );

  const totalSiteLimit = sites.reduce(
    (sum, site) => sum + site.limitKw,
    0
  );

  const utilization =
    totalSiteLimit > 0
      ? (allocatedPower / totalSiteLimit) * 100
      : 0;

  const energyDelivered = 61.4;

  const stats = [
    {
      label: "Total Chargers",
      value: totalChargers,
      icon: "🔌",
    },
    {
      label: "Active Sessions",
      value: activeSessions,
      icon: "🔋",
    },
    {
      label: "Allocated Power",
      value: `${allocatedPower} kW`,
      icon: "⚡",
    },
    {
      label: "Energy Delivered",
      value: `${energyDelivered} kWh`,
      icon: "📊",
    },
  ];

  return (
    <div className="cf-dashboard">
      <div className="cf-dashboard-header">
        <div>
          <h1>Dashboard</h1>
          <p>Charging infrastructure overview</p>
        </div>

        <span className="cf-dashboard-demo">
          Demo Data
        </span>
      </div>

      <div className="cf-dashboard-stats">
        {stats.map((stat) => (
          <div
            className="cf-dashboard-stat-card"
            key={stat.label}
          >
            <div className="cf-dashboard-stat-top">
              <span>{stat.label}</span>
              <span className="cf-dashboard-stat-icon">
                {stat.icon}
              </span>
            </div>

            <strong>{stat.value}</strong>
          </div>
        ))}
      </div>

      <div className="cf-dashboard-grid">
        <section className="cf-dashboard-panel">
          <div className="cf-dashboard-panel-header">
            <div>
              <h2>Power Usage</h2>
              <p>Simulated power allocation history</p>
            </div>
          </div>

          <div className="cf-dashboard-chart">
            {powerHistory.map((point) => (
              <div
                className="cf-dashboard-chart-item"
                key={point.time}
              >
                <div className="cf-dashboard-chart-value">
                  {point.power} kW
                </div>

                <div className="cf-dashboard-chart-track">
                  <div
                    className="cf-dashboard-chart-bar"
                    style={{
                      height: `${point.power}%`,
                    }}
                    title={`${point.time}: ${point.power} kW`}
                  />
                </div>

                <span>{point.time}</span>
              </div>
            ))}
          </div>

          <p className="cf-dashboard-chart-note">
            Chart scale: 0-100 kW.
            Values are simulated, not live measurements.
          </p>
        </section>

        <section className="cf-dashboard-panel">
          <div className="cf-dashboard-panel-header">
            <div>
              <h2>Power Allocation</h2>
              <p>Power usage by charging site</p>
            </div>
          </div>

          <div className="cf-dashboard-power-summary">
            <div>
              <span>Total Site Limits</span>
              <strong>{totalSiteLimit} kW</strong>
            </div>

            <div>
              <span>Allocated Power</span>
              <strong>{allocatedPower} kW</strong>
            </div>

            <div>
              <span>Utilization</span>
              <strong>{utilization.toFixed(1)}%</strong>
            </div>
          </div>

          <div className="cf-dashboard-sites">
            {sites.map((site) => {
              const percentage =
                (site.allocatedKw / site.limitKw) * 100;

              return (
                <div
                  className="cf-dashboard-site"
                  key={site.id}
                >
                  <div className="cf-dashboard-site-label">
                    <span>{site.name}</span>
                    <strong>
                      {site.allocatedKw} / {site.limitKw} kW
                    </strong>
                  </div>

                  <div className="cf-dashboard-progress">
                    <div
                      className={
                        percentage > 100
                          ? "cf-dashboard-progress-fill over"
                          : "cf-dashboard-progress-fill"
                      }
                      style={{
                        width: `${Math.min(percentage, 100)}%`,
                      }}
                    />
                  </div>

                  {percentage > 100 && (
                    <p className="cf-dashboard-warning">
                      Power limit exceeded
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="cf-dashboard-panel">
        <div className="cf-dashboard-panel-header">
          <div>
            <h2>Charging Stations</h2>
            <p>Current simulated charger status</p>
          </div>
        </div>

        <div className="cf-dashboard-table-scroll">
          <table className="cf-dashboard-table">
            <thead>
              <tr>
                <th>Charger</th>
                <th>Site</th>
                <th>Max Power</th>
                <th>Allocated</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {chargers.map((charger) => (
                <tr key={charger.id}>
                  <td>{charger.name}</td>
                  <td>{charger.site}</td>
                  <td>{charger.maxPowerKw} kW</td>
                  <td>{charger.allocatedKw} kW</td>
                  <td>
                    <span
                      className={
                        `cf-dashboard-status ${charger.status.toLowerCase()}`
                      }
                    >
                      {charger.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="cf-dashboard-note">
        Dashboard preview only. Data is not synchronized
        with Chargers, Requests, Sessions or the backend
        optimization planner.
      </p>
    </div>
  );
}
