
import React, { useEffect, useState } from "react";
import { apiRequest } from "../services/api";
import "./Dashboard.css";

const formatKw = (value) => `${Number(value).toFixed(1)} kW`;

const statusLabels = {
  available: "Available",
  charging: "Charging",
  faulted: "Faulted",
  offline: "Offline",
};

export default function Dashboard() {
  const [site, setSite] = useState(null);
  const [chargers, setChargers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadDashboard() {
    setIsLoading(true);
    setError("");

    try {
      const [siteData, pointsData] = await Promise.all([
        apiRequest("/site"),
        apiRequest("/charge-points"),
      ]);

      if (!Array.isArray(pointsData)) {
        throw new Error("Invalid charging points response.");
      }

      setSite(siteData);
      setChargers(pointsData);
    } catch (err) {
      setError(err.message || "Failed to load dashboard.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (isLoading) {
    return (
      <div className="cf-dashboard">
        <h1>Dashboard</h1>
        <p>Loading charging infrastructure...</p>
      </div>
    );
  }

  if (error || !site) {
    return (
      <div className="cf-dashboard">
        <h1>Dashboard</h1>

        <p role="alert">
          {error || "Site information is unavailable."}
        </p>

        <button type="button" onClick={loadDashboard}>
          Try Again
        </button>
      </div>
    );
  }

  const totalChargers = chargers.length;

  const chargingPoints = chargers.filter(
    (charger) => charger.status === "charging"
  ).length;

  const availableChargers = chargers.filter(
    (charger) => charger.status === "available"
  ).length;

  const faultedChargers = chargers.filter(
    (charger) => charger.status === "faulted"
  ).length;

  const totalSitePower = Number(site.max_total_power_kw);
  const buildingReserve = Number(site.building_reserve_kw);

  const availableEvPower = totalSitePower - buildingReserve;

  const totalConfiguredLimits = chargers.reduce(
    (sum, charger) =>
      sum + Number(charger.current_limit_kw),
    0
  );

  const limitsExceedCapacity =
    totalConfiguredLimits > availableEvPower;

  const stats = [
    {
      label: "Total Chargers",
      value: totalChargers,
      icon: "🔌",
    },
    {
      label: "Charging Points",
      value: chargingPoints,
      icon: "🔋",
    },
    {
      label: "EV Power Capacity",
      value: formatKw(availableEvPower),
      icon: "⚡",
    },
    {
      label: "Energy Delivered",
      value: "N/A",
      icon: "📊",
    },
  ];

  const maxPointPower = Math.max(
    1,
    ...chargers.map(
      (charger) => Number(charger.max_power_kw)
    )
  );

  return (
    <div className="cf-dashboard">
      <div className="cf-dashboard-header">
        <div>
          <h1>Dashboard</h1>
          <p>Charging infrastructure overview</p>
        </div>

        <span className="cf-dashboard-demo">
          Backend Connected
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
              <h2>Configured Charger Limits</h2>
              <p>
                Maximum configured power per charging point
              </p>
            </div>
          </div>

          <div className="cf-dashboard-chart">
            {chargers.map((charger) => {
              const limit = Number(
                charger.current_limit_kw
              );

              const percentage =
                (limit / maxPointPower) * 100;

              return (
                <div
                  className="cf-dashboard-chart-item"
                  key={charger.id}
                >
                  <div className="cf-dashboard-chart-value">
                    {limit} kW
                  </div>

                  <div className="cf-dashboard-chart-track">
                    <div
                      className="cf-dashboard-chart-bar"
                      style={{
                        height: `${Math.min(
                          Math.max(percentage, 0),
                          100
                        )}%`,
                      }}
                      title={`${charger.code}: ${limit} kW`}
                    />
                  </div>

                  <span>{charger.code}</span>
                </div>
              );
            })}
          </div>

          <p className="cf-dashboard-chart-note">
            Chart scale: 0–{maxPointPower} kW.
            These values are configured power ceilings,
            not actual power consumption.
          </p>
        </section>

        <section className="cf-dashboard-panel">
          <div className="cf-dashboard-panel-header">
            <div>
              <h2>Power Configuration</h2>
              <p>Power constraints for the charging site</p>
            </div>
          </div>

          <div className="cf-dashboard-power-summary">
            <div>
              <span>Total Site Power</span>
              <strong>{formatKw(totalSitePower)}</strong>
            </div>

            <div>
              <span>Building Reserve</span>
              <strong>{formatKw(buildingReserve)}</strong>
            </div>

            <div>
              <span>EV Capacity</span>
              <strong>{formatKw(availableEvPower)}</strong>
            </div>
          </div>

          <div className="cf-dashboard-sites">
            <div className="cf-dashboard-site">
              <div className="cf-dashboard-site-label">
                <span>{site.name}</span>

                <strong>
                  {formatKw(totalConfiguredLimits)}
                  {" / "}
                  {formatKw(availableEvPower)}
                </strong>
              </div>

              <div className="cf-dashboard-progress">
                <div
                  className={
                    limitsExceedCapacity
                      ? "cf-dashboard-progress-fill over"
                      : "cf-dashboard-progress-fill"
                  }
                  style={{
                    width: `${
                      availableEvPower > 0
                        ? Math.min(
                            (totalConfiguredLimits /
                              availableEvPower) *
                              100,
                            100
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>

              {limitsExceedCapacity && (
                <p className="cf-dashboard-warning">
                  Configured point limits exceed the
                  shared EV power capacity. The planner
                  must enforce the site constraint.
                </p>
              )}
            </div>
          </div>

          <p className="cf-dashboard-chart-note">
            The progress bar compares configured point
            ceilings with available EV capacity.
            It does not show real-time utilization.
          </p>
        </section>
      </div>

      <section className="cf-dashboard-panel">
        <div className="cf-dashboard-panel-header">
          <div>
            <h2>Charging Stations</h2>
            <p>
              Current charging point data from PostgreSQL
            </p>
          </div>
        </div>

        <div className="cf-dashboard-power-summary">
          <div>
            <span>Available</span>
            <strong>{availableChargers}</strong>
          </div>

          <div>
            <span>Charging</span>
            <strong>{chargingPoints}</strong>
          </div>

          <div>
            <span>Faulted</span>
            <strong>{faultedChargers}</strong>
          </div>
        </div>

        <div className="cf-dashboard-table-scroll">
          <table className="cf-dashboard-table">
            <thead>
              <tr>
                <th>Charger</th>
                <th>Location</th>
                <th>Max Power</th>
                <th>Current Limit</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {chargers.map((charger) => {
                const status = String(
                  charger.status || "offline"
                ).toLowerCase();

                return (
                  <tr key={charger.id}>
                    <td>{charger.code}</td>
                    <td>{charger.location}</td>

                    <td>
                      {formatKw(charger.max_power_kw)}
                    </td>

                    <td>
                      {formatKw(charger.current_limit_kw)}
                    </td>

                    <td>
                      <span
                        className={`cf-dashboard-status ${status}`}
                      >
                        {statusLabels[status] || status}
                      </span>
                    </td>
                  </tr>
                );
              })}

              {chargers.length === 0 && (
                <tr>
                  <td colSpan="5">
                    No charging stations found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <p className="cf-dashboard-note">
        Dashboard data is loaded from the ChargeFlow
        backend. Actual energy delivered, live power
        allocation and historical consumption will be
        available after integration with the planner,
        simulation and monitoring modules.
      </p>
    </div>
  );
}
