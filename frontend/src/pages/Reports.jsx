
import React, { useMemo, useState } from "react";
import "./Reports.css";

const demoSessions = [
  { id: "SES-101", charger: "AC-01", date: "2026-12-13", energy: 18.5, capacity: 72, cost: 5.55, status: "Completed" },
  { id: "SES-102", charger: "DC-01", date: "2026-12-14", energy: 32, capacity: 85, cost: 9.6, status: "Completed" },
  { id: "SES-103", charger: "AC-02", date: "2026-12-15", energy: 11.4, capacity: 58, cost: 3.42, status: "Completed" },
  { id: "SES-104", charger: "DC-01", date: "2026-12-16", energy: 26.8, capacity: 90, cost: 8.04, status: "Completed" },
  { id: "SES-105", charger: "AC-01", date: "2026-12-17", energy: 14.2, capacity: 65, cost: 4.26, status: "Completed" },
  { id: "SES-106", charger: "AC-02", date: "2026-12-18", energy: 9.6, capacity: 46, cost: 2.88, status: "Interrupted" },
];

const formatNumber = (n) => n.toFixed(2);

export default function Reports() {
  const [period, setPeriod] = useState("all");
  const [charger, setCharger] = useState("all");

  const latestDate = "2026-12-18";

  const filtered = useMemo(() => {
    const end = new Date(`${latestDate}T00:00:00Z`);

    return demoSessions.filter((session) => {
      const sessionDate = new Date(`${session.date}T00:00:00Z`);
      const daysDifference = Math.round(
        (end - sessionDate) / 86400000
      );

      const matchesPeriod =
        period === "all" ||
        daysDifference < Number(period);

      const matchesCharger =
        charger === "all" || session.charger === charger;

      return matchesPeriod && matchesCharger;
    });
  }, [period, charger]);

  const totalEnergy = filtered.reduce(
    (sum, s) => sum + s.energy, 0
  );

  const totalCost = filtered.reduce(
    (sum, s) => sum + s.cost, 0
  );

  const completed = filtered.filter(
    (s) => s.status === "Completed"
  ).length;

  // Arithmetic mean of demonstration utilization samples.
  const utilization = filtered.length
    ? filtered.reduce((sum, s) => sum + s.capacity, 0) /
      filtered.length
    : 0;

  const energyByDay = Object.entries(
    filtered.reduce((result, s) => {
      result[s.date] = (result[s.date] || 0) + s.energy;
      return result;
    }, {})
  ).sort(([a], [b]) => a.localeCompare(b));

  const maxEnergy = Math.max(
    1,
    ...energyByDay.map(([, energy]) => energy)
  );

  function exportCSV() {
    const rows = [
      ["Session ID", "Charger", "Date", "Energy kWh", "Cost EUR", "Status"],
      ...filtered.map((s) => [
        s.id,
        s.charger,
        s.date,
        s.energy,
        s.cost,
        s.status,
      ]),
    ];

    const csv = rows.map((row) => row.join(",")).join("\r\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "chargeflow-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="reports-page">
      <div className="reports-header">
        <div>
          <h1>Reports & Analytics</h1>
          <p>Energy consumption and charging performance</p>
        </div>

        <button className="reports-primary" onClick={exportCSV}>
          Export CSV
        </button>
      </div>

      <p className="reports-demo">
        Demo Data – illustrative results, not connected to the backend.
      </p>

      <div className="reports-filters">
        <label>
          Period
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option value="all">All Time</option>
            <option value="7">Last 7 Demo Days</option>
            <option value="3">Last 3 Demo Days</option>
          </select>
        </label>

        <label>
          Charger
          <select
            value={charger}
            onChange={(e) => setCharger(e.target.value)}
          >
            <option value="all">All Chargers</option>
            <option value="AC-01">AC-01</option>
            <option value="AC-02">AC-02</option>
            <option value="DC-01">DC-01</option>
          </select>
        </label>
      </div>

      <div className="reports-stats">
        <article className="reports-stat">
          <span>Total Energy Delivered</span>
          <strong>{formatNumber(totalEnergy)} kWh</strong>
        </article>

        <article className="reports-stat">
          <span>Completed Sessions</span>
          <strong>{completed}</strong>
        </article>

        <article className="reports-stat">
          <span>Average Utilization (Demo)</span>
          <strong>{utilization.toFixed(1)}%</strong>
        </article>

        <article className="reports-stat">
          <span>Estimated Energy Cost</span>
          <strong>€{formatNumber(totalCost)}</strong>
        </article>
      </div>

      <div className="reports-panel">
        <h2>Energy Delivered by Day</h2>

        {energyByDay.length === 0 ? (
          <p>No data for the selected filters.</p>
        ) : (
          <div className="reports-chart">
            {energyByDay.map(([date, energy]) => (
              <div className="reports-bar-item" key={date}>
                <span>{energy.toFixed(1)} kWh</span>
                <div className="reports-bar-track">
                  <div
                    className="reports-bar"
                    style={{
                      height: `${(energy / maxEnergy) * 100}%`,
                    }}
                  />
                </div>
                <small>{date.slice(5)}</small>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="reports-panel">
        <h2>Charging Session Report</h2>

        <div className="reports-table-scroll">
          <table className="reports-table">
            <thead>
              <tr>
                <th>Session</th>
                <th>Charger</th>
                <th>Date</th>
                <th>Energy</th>
                <th>Cost</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filtered.map((s) => (
                <tr key={s.id}>
                  <td>{s.id}</td>
                  <td>{s.charger}</td>
                  <td>{s.date}</td>
                  <td>{s.energy.toFixed(1)} kWh</td>
                  <td>€{s.cost.toFixed(2)}</td>
                  <td>{s.status}</td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan="6">No matching sessions.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
