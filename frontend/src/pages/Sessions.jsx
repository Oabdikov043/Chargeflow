
import React, { useState } from "react";
import "./Sessions.css";

const hoursAgo = (hours) =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

const initialSessions = [
  {
    id: "SES-001",
    requestId: "REQ-101",
    charger: "Charger AC-01",
    status: "Charging",
    targetKwh: 24,
    deliveredKwh: 8.4,
    powerKw: 11,
    startedAt: hoursAgo(0.6),
    endedAt: null,
  },
  {
    id: "SES-002",
    requestId: "REQ-102",
    charger: "Charger DC-01",
    status: "Charging",
    targetKwh: 50,
    deliveredKwh: 30.5,
    powerKw: 45,
    startedAt: hoursAgo(0.75),
    endedAt: null,
  },
  {
    id: "SES-003",
    requestId: "REQ-099",
    charger: "Charger AC-02",
    status: "Completed",
    targetKwh: 16,
    deliveredKwh: 16,
    powerKw: 0,
    startedAt: hoursAgo(5),
    endedAt: hoursAgo(3),
  },
  {
    id: "SES-004",
    requestId: "REQ-098",
    charger: "Charger DC-02",
    status: "Interrupted",
    targetKwh: 28,
    deliveredKwh: 6.5,
    powerKw: 0,
    startedAt: hoursAgo(6),
    endedAt: hoursAgo(5.5),
  },
];

export default function Sessions() {
  const [sessions] = useState(initialSessions);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const activeSessions = sessions.filter(
    (session) => session.status === "Charging"
  );

  const completedSessions = sessions.filter(
    (session) => session.status === "Completed"
  );

  const totalEnergy = sessions.reduce(
    (sum, session) => sum + session.deliveredKwh,
    0
  );

  const activePower = activeSessions.reduce(
    (sum, session) => sum + session.powerKw,
    0
  );

  const filteredSessions = sessions.filter((session) => {
    const matchesSearch =
      `${session.id} ${session.requestId} ${session.charger}`
        .toLowerCase()
        .includes(search.toLowerCase());

    const matchesStatus =
      statusFilter === "All" ||
      session.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  function formatDate(date) {
    if (!date) return "—";

    return new Date(date).toLocaleString("bg-BG", {
      dateStyle: "short",
      timeStyle: "short",
    });
  }

  function getProgress(session) {
    if (session.targetKwh <= 0) return 0;

    return Math.min(
      100,
      Math.max(
        0,
        (session.deliveredKwh / session.targetKwh) * 100
      )
    );
  }

  function getDuration(session) {
    const start = new Date(session.startedAt).getTime();
    const end = session.endedAt
      ? new Date(session.endedAt).getTime()
      : Date.now();

    const minutes = Math.max(
      0,
      Math.floor((end - start) / 60000)
    );

    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    return hours > 0
      ? `${hours}h ${remainingMinutes}m`
      : `${minutes}m`;
  }

  return (
    <section className="cf-sessions-page">
      <div className="cf-sessions-heading">
        <h1>Charging Sessions</h1>
        <p>Monitor charging activity and energy delivery</p>
      </div>

      <div className="cf-sessions-stats">
        <div className="cf-sessions-stat">
          <span>Active Sessions</span>
          <strong>{activeSessions.length}</strong>
        </div>

        <div className="cf-sessions-stat">
          <span>Completed</span>
          <strong>{completedSessions.length}</strong>
        </div>

        <div className="cf-sessions-stat">
          <span>Energy Delivered</span>
          <strong>{totalEnergy.toFixed(1)} kWh</strong>
        </div>

        <div className="cf-sessions-stat">
          <span>Current Power</span>
          <strong>{activePower.toFixed(1)} kW</strong>
        </div>
      </div>

      <div className="cf-sessions-panel">
        <div className="cf-sessions-toolbar">
          <input
            type="search"
            placeholder="Search sessions..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value)
            }
          >
            <option value="All">All Statuses</option>
            <option value="Charging">Charging</option>
            <option value="Completed">Completed</option>
            <option value="Interrupted">Interrupted</option>
          </select>
        </div>

        <div className="cf-sessions-list">
          {filteredSessions.map((session) => {
            const progress = getProgress(session);

            return (
              <article
                key={session.id}
                className="cf-session-card"
              >
                <div className="cf-session-top">
                  <div>
                    <h2>{session.id}</h2>
                    <p>{session.charger}</p>
                  </div>

                  <span
                    className={`cf-session-status ${session.status.toLowerCase()}`}
                  >
                    {session.status}
                  </span>
                </div>

                <div className="cf-session-details">
                  <div>
                    <span>Request</span>
                    <strong>{session.requestId}</strong>
                  </div>

                  <div>
                    <span>Current Power</span>
                    <strong>{session.powerKw} kW</strong>
                  </div>

                  <div>
                    <span>Duration</span>
                    <strong>{getDuration(session)}</strong>
                  </div>

                  <div>
                    <span>Started</span>
                    <strong>
                      {formatDate(session.startedAt)}
                    </strong>
                  </div>
                </div>

                <div className="cf-session-energy">
                  <div className="cf-session-energy-heading">
                    <span>Energy Delivered</span>
                    <strong>
                      {session.deliveredKwh.toFixed(1)} /
                      {" "}
                      {session.targetKwh.toFixed(1)} kWh
                    </strong>
                  </div>

                  <div
                    className="cf-session-progress"
                    role="progressbar"
                    aria-label={`${session.id} energy progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress)}
                  >
                    <div
                      className="cf-session-progress-fill"
                      style={{ width: `${progress}%` }}
                    />
                  </div>

                  <p>{progress.toFixed(1)}% completed</p>
                </div>

                {session.endedAt && (
                  <p className="cf-session-ended">
                    Ended: {formatDate(session.endedAt)}
                  </p>
                )}
              </article>
            );
          })}

          {filteredSessions.length === 0 && (
            <p className="cf-sessions-empty">
              No sessions found.
            </p>
          )}
        </div>
      </div>

      <p className="cf-sessions-note">
        Demo data only. Session values are not live
        and are not connected to the backend or OCPP simulator.
      </p>
    </section>
  );
}
