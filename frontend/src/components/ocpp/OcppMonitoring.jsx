
import React, { useState } from "react";
import "./OcppMonitoring.css";

const demoEvents = [
  {
    minute: 0,
    charger: "AC-01",
    action: "BootNotification",
    direction: "Charger → Server",
    result: "Accepted",
    details: "Charger registration accepted",
  },
  {
    minute: 1,
    charger: "DC-01",
    action: "BootNotification",
    direction: "Charger → Server",
    result: "Accepted",
    details: "Charger registration accepted",
  },
  {
    minute: 2,
    charger: "AC-01",
    action: "StatusNotification",
    direction: "Charger → Server",
    result: "Received",
    details: "Connector status: Charging",
  },
  {
    minute: 3,
    charger: "AC-01",
    action: "SetChargingProfile",
    direction: "Server → Charger",
    result: "Accepted",
    details: "Charging power limit: 11 kW",
  },
  {
    minute: 5,
    charger: "AC-01",
    action: "MeterValues",
    direction: "Charger → Server",
    result: "Received",
    details: "Reported power: 11 kW",
  },
  {
    minute: 7,
    charger: "DC-01",
    action: "Heartbeat",
    direction: "Charger → Server",
    result: "Received",
    details: "Heartbeat response received",
  },
  {
    minute: 10,
    charger: "DC-01",
    action: "SetChargingProfile",
    direction: "Server → Charger",
    result: "Rejected",
    details: "New charging profile rejected",
  },
  {
    minute: 15,
    charger: "DC-01",
    action: "SetChargingProfile",
    direction: "Server → Charger",
    result: "Timeout",
    details: "No confirmation received",
  },
];

export default function OcppMonitoring({
  status,
  elapsedMinutes,
}) {
  const [filter, setFilter] = useState("All");

  const visibleEvents =
    status === "idle"
      ? []
      : demoEvents.filter(
          (event) => event.minute <= elapsedMinutes
        );

  const filteredEvents = visibleEvents
    .filter(
      (event) =>
        filter === "All" || event.action === filter
    )
    .slice()
    .reverse();

  const rejectedCount = visibleEvents.filter(
    (event) => event.result === "Rejected"
  ).length;

  const timeoutCount = visibleEvents.filter(
    (event) => event.result === "Timeout"
  ).length;

  return (
    <section className="ocpp-panel">
      <div className="ocpp-header">
        <div>
          <h2>OCPP 1.6J Monitoring</h2>
          <p>Simulated charger communication events</p>
        </div>

        <span className="ocpp-demo">DEMO</span>
      </div>

      <div className="ocpp-stats">
        <div>
          <span>Total Events</span>
          <strong>{visibleEvents.length}</strong>
        </div>

        <div>
          <span>Rejected Commands</span>
          <strong>{rejectedCount}</strong>
        </div>

        <div>
          <span>Timeouts</span>
          <strong>{timeoutCount}</strong>
        </div>
      </div>

      <div className="ocpp-toolbar">
        <h3>Event Log</h3>

        <select
          aria-label="Filter OCPP messages"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="All">All Messages</option>
          <option value="BootNotification">
            BootNotification
          </option>
          <option value="Heartbeat">Heartbeat</option>
          <option value="StatusNotification">
            StatusNotification
          </option>
          <option value="MeterValues">MeterValues</option>
          <option value="SetChargingProfile">
            SetChargingProfile
          </option>
        </select>
      </div>

      <div className="ocpp-table-wrapper">
        <table className="ocpp-table">
          <thead>
            <tr>
              <th>Sim. Time</th>
              <th>Charger</th>
              <th>Message</th>
              <th>Direction</th>
              <th>Result</th>
              <th>Details</th>
            </tr>
          </thead>

          <tbody>
            {filteredEvents.map((event) => (
              <tr
                key={`${event.minute}-${event.charger}-${event.action}`}
              >
                <td>{event.minute} min</td>
                <td>{event.charger}</td>
                <td>{event.action}</td>
                <td>{event.direction}</td>
                <td>
                  <span
                    className={`ocpp-result ${event.result.toLowerCase()}`}
                  >
                    {event.result}
                  </span>
                </td>
                <td>{event.details}</td>
              </tr>
            ))}

            {filteredEvents.length === 0 && (
              <tr>
                <td colSpan="6" className="ocpp-empty">
                  {status === "idle"
                    ? "Start the simulation to see OCPP events."
                    : "No matching events yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {timeoutCount > 0 && (
        <p className="ocpp-warning" role="status">
          Warning: A charging profile command has not
          been confirmed. It must not be treated as applied.
        </p>
      )}

      <p className="ocpp-note">
        Demonstration only. These are predefined events,
        not actual OCPP messages received over WebSocket.
      </p>
    </section>
  );
}
