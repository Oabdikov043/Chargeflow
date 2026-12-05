
import React, { useEffect, useState } from "react";
import "./Simulation.css";
import OcppMonitoring from "../components/ocpp/OcppMonitoring";

const SIMULATION_DURATION = 60;
const SITE_POWER_LIMIT = 100;
const ENERGY_PRICE = 0.30;

const demoChargers = [
  {
    id: "CP-001",
    name: "Charger AC-01",
    connection: "Connected",
    allocatedKw: 11,
  },
  {
    id: "CP-002",
    name: "Charger DC-01",
    connection: "Connected",
    allocatedKw: 45,
  },
  {
    id: "CP-003",
    name: "Charger AC-02",
    connection: "Connected",
    allocatedKw: 0,
  },
  {
    id: "CP-004",
    name: "Charger DC-02",
    connection: "Offline",
    allocatedKw: 0,
  },
];

const plannedPower = demoChargers.reduce(
  (sum, charger) => sum + charger.allocatedKw,
  0
);

export default function Simulation() {
  const [status, setStatus] = useState("idle");
  const [elapsedMinutes, setElapsedMinutes] = useState(0);
  const [events, setEvents] = useState([]);

  function addEvent(message) {
    const event = {
      id: crypto.randomUUID(),
      time: new Date().toLocaleTimeString("bg-BG"),
      message,
    };

    setEvents((prev) => [event, ...prev].slice(0, 8));
  }

  useEffect(() => {
    if (status !== "running") return;

    const timer = setInterval(() => {
      setElapsedMinutes((prev) =>
        Math.min(prev + 1, SIMULATION_DURATION)
      );
    }, 1000);

    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (
      status === "running" &&
      elapsedMinutes >= SIMULATION_DURATION
    ) {
      setStatus("completed");
      addEvent("Simulation completed successfully.");
    }
  }, [elapsedMinutes, status]);

  function handleStart() {
    setElapsedMinutes(0);
    setEvents([]);
    setStatus("running");
    addEvent("Demo simulation started.");
  }

  function handlePause() {
    setStatus("paused");
    addEvent("Simulation paused.");
  }

  function handleResume() {
    setStatus("running");
    addEvent("Simulation resumed.");
  }

  function handleStop() {
    setStatus("stopped");
    addEvent("Simulation stopped.");
  }

  const isRunning = status === "running";

  const currentPower = isRunning ? plannedPower : 0;

  const energyDelivered =
    (plannedPower * elapsedMinutes) / 60;

  const estimatedCost = energyDelivered * ENERGY_PRICE;

  const progress =
    (elapsedMinutes / SIMULATION_DURATION) * 100;

  const connectedCount = demoChargers.filter(
    (charger) => charger.connection === "Connected"
  ).length;

  function getChargerStatus(charger) {
    if (charger.connection === "Offline") return "Offline";

    if (charger.allocatedKw === 0) return "Available";

    if (status === "running") return "Charging";
    if (status === "paused") return "Paused";
    if (status === "completed") return "Completed";

    return "Ready";
  }

  return (
    <section className="sim-page">
      <div className="sim-heading">
        <div>
          <h1>Simulation Control</h1>
          <p>Monitor simulated EV charging activity</p>
        </div>

        <span className="sim-demo-badge">Demo Mode</span>
      </div>

      <div className="sim-stats">
        <div className="sim-stat">
          <span>Status</span>
          <strong className="sim-capitalize">{status}</strong>
        </div>

        <div className="sim-stat">
          <span>Current Power</span>
          <strong>{currentPower} kW</strong>
        </div>

        <div className="sim-stat">
          <span>Energy Delivered</span>
          <strong>{energyDelivered.toFixed(2)} kWh</strong>
        </div>

        <div className="sim-stat">
          <span>Estimated Cost</span>
          <strong>€{estimatedCost.toFixed(2)}</strong>
        </div>
      </div>

      <div className="sim-grid">
        <div className="sim-panel">
          <h2>Simulation Controls</h2>

          <p>
            One real second represents one simulated minute.
          </p>

          <div className="sim-controls">
            <button
              className="sim-btn sim-start"
              disabled={
                status === "running" || status === "paused"
              }
              onClick={handleStart}
            >
              ▶ Start
            </button>

            <button
              className="sim-btn sim-pause"
              disabled={status !== "running"}
              onClick={handlePause}
            >
              ⏸ Pause
            </button>

            <button
              className="sim-btn sim-resume"
              disabled={status !== "paused"}
              onClick={handleResume}
            >
              ↻ Resume
            </button>

            <button
              className="sim-btn sim-stop"
              disabled={
                status !== "running" && status !== "paused"
              }
              onClick={handleStop}
            >
              ■ Stop
            </button>
          </div>

          <div className="sim-progress-info">
            <span>Simulation Progress</span>
            <strong>
              {elapsedMinutes} / {SIMULATION_DURATION} min
            </strong>
          </div>

          <div className="sim-progress">
            <div style={{ width: `${progress}%` }} />
          </div>

          <p className="sim-small-text">
            Progress: {progress.toFixed(1)}%
          </p>
        </div>

        <div className="sim-panel">
          <h2>Site Power Monitoring</h2>

          <div className="sim-power-row">
            <span>Site Power Limit</span>
            <strong>{SITE_POWER_LIMIT} kW</strong>
          </div>

          <div className="sim-power-row">
            <span>Planned Allocation</span>
            <strong>{plannedPower} kW</strong>
          </div>

          <div className="sim-power-row">
            <span>Current Usage</span>
            <strong>{currentPower} kW</strong>
          </div>

          <div className="sim-progress-info">
            <span>Power Utilization</span>
            <strong>
              {((currentPower / SITE_POWER_LIMIT) * 100).toFixed(1)}%
            </strong>
          </div>

          <div className="sim-progress">
            <div
              style={{
                width: `${Math.min(
                  100,
                  (currentPower / SITE_POWER_LIMIT) * 100
                )}%`,
              }}
            />
          </div>

          <p className="sim-small-text">
            Connected chargers: {connectedCount} /{" "}
            {demoChargers.length}
          </p>
        </div>
      </div>

      <div className="sim-panel sim-section">
        <h2>Charger Monitoring</h2>

        <div className="sim-table-wrapper">
          <table className="sim-table">
            <thead>
              <tr>
                <th>Charger</th>
                <th>Connection</th>
                <th>Allocated Power</th>
                <th>Current Power</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {demoChargers.map((charger) => {
                const chargerStatus = getChargerStatus(charger);

                return (
                  <tr key={charger.id}>
                    <td>{charger.name}</td>
                    <td>{charger.connection}</td>
                    <td>{charger.allocatedKw} kW</td>
                    <td>
                      {isRunning ? charger.allocatedKw : 0} kW
                    </td>
                    <td>
                      <span
                        className={`sim-status ${chargerStatus.toLowerCase()}`}
                      >
                        {chargerStatus}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

        <OcppMonitoring status={status}elapsedMinutes={elapsedMinutes}/>

        
      <div className="sim-grid sim-section">
        <div className="sim-panel">
          <h2>Alerts</h2>

          {demoChargers.some(
            (charger) => charger.connection === "Offline"
          ) && (
            <p className="sim-alert">
              ⚠ Charger DC-02 is offline.
            </p>
          )}

          {plannedPower > SITE_POWER_LIMIT ? (
            <p className="sim-alert">
              ⚠ Planned allocation exceeds the site limit.
            </p>
          ) : (
            <p className="sim-success">
              ✓ Planned power is within the site limit.
            </p>
          )}
        </div>

        <div className="sim-panel">
          <h2>Simulation Events</h2>

          {events.length === 0 ? (
            <p>No events recorded yet.</p>
          ) : (
            <ul className="sim-events">
              {events.map((event) => (
                <li key={event.id}>
                  <span>{event.time}</span>
                  <span>{event.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="sim-disclaimer">
        Frontend demonstration only. No real charger
        commands, OCPP messages or backend requests are sent.
        Energy and cost are calculated from fixed demo values.
      </p>
    </section>
  );
}
