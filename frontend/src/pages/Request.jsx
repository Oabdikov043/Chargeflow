
import React, { useState } from "react";
import "./Request.css";

const chargerOptions = [
  "Charger AC-01",
  "Charger DC-01",
  "Charger AC-02",
  "Charger DC-02",
];

const initialRequests = [
  {
    id: "REQ-001",
    charger: "Charger AC-01",
    energyKwh: 18,
    deadline: new Date(
      Date.now() + 6 * 60 * 60 * 1000
    ).toISOString(),
    status: "Pending",
  },
  {
    id: "REQ-002",
    charger: "Charger DC-01",
    energyKwh: 35,
    deadline: new Date(
      Date.now() + 10 * 60 * 60 * 1000
    ).toISOString(),
    status: "Scheduled",
  },
];

const emptyForm = {
  charger: "",
  energyKwh: "",
  deadline: "",
};

export default function Requests() {
  const [requests, setRequests] = useState(initialRequests);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [error, setError] = useState("");

  const pendingCount = requests.filter(
    (r) => r.status === "Pending"
  ).length;

  const scheduledCount = requests.filter(
    (r) => r.status === "Scheduled"
  ).length;

  const filteredRequests = requests.filter((request) => {
    const matchesSearch =
      `${request.id} ${request.charger}`
        .toLowerCase()
        .includes(search.toLowerCase());

    const matchesStatus =
      statusFilter === "All" ||
      request.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  function handleChange(event) {
    const { name, value } = event.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));

    setError("");
  }

  function handleSubmit(event) {
    event.preventDefault();

    const energy = Number(form.energyKwh);
    const deadline = new Date(form.deadline);

    if (!chargerOptions.includes(form.charger)) {
      setError("Please select a valid charger.");
      return;
    }

    if (
      !form.energyKwh ||
      !Number.isFinite(energy) ||
      energy <= 0
    ) {
      setError("Energy must be greater than 0.");
      return;
    }

    if (
      !form.deadline ||
      !Number.isFinite(deadline.getTime()) ||
      deadline.getTime() <= Date.now()
    ) {
      setError("Deadline must be in the future.");
      return;
    }

    const newRequest = {
      id: `REQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      charger: form.charger,
      energyKwh: energy,
      deadline: deadline.toISOString(),
      status: "Pending",
    };

    setRequests((prev) => [newRequest, ...prev]);
    setForm(emptyForm);
    setError("");
    setShowForm(false);
  }

  function formatDeadline(date) {
    return new Date(date).toLocaleString("bg-BG", {
      dateStyle: "short",
      timeStyle: "short",
    });
  }

  return (
    <section className="cf-requests-page">
      <div className="cf-requests-heading">
        <div>
          <h1>Charging Requests</h1>
          <p>Manage and monitor charging requests</p>
        </div>

        <button
          type="button"
          className="cf-requests-primary"
          onClick={() => {
            setShowForm((prev) => !prev);
            setError("");
          }}
        >
          {showForm ? "Cancel" : "+ New Request"}
        </button>
      </div>

      <div className="cf-requests-stats">
        <div className="cf-requests-stat">
          <span>Total Requests</span>
          <strong>{requests.length}</strong>
        </div>

        <div className="cf-requests-stat">
          <span>Pending</span>
          <strong>{pendingCount}</strong>
        </div>

        <div className="cf-requests-stat">
          <span>Scheduled</span>
          <strong>{scheduledCount}</strong>
        </div>
      </div>

      {showForm && (
        <form
          className="cf-requests-card"
          onSubmit={handleSubmit}
        >
          <h2>Create Charging Request</h2>

          <div className="cf-requests-form-grid">
            <label>
              Charging Point
              <select
                name="charger"
                value={form.charger}
                onChange={handleChange}
                required
              >
                <option value="">Select charger</option>

                {chargerOptions.map((charger) => (
                  <option key={charger} value={charger}>
                    {charger}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Required Energy (kWh)
              <input
                name="energyKwh"
                type="number"
                min="0.1"
                step="0.1"
                placeholder="e.g. 25"
                value={form.energyKwh}
                onChange={handleChange}
                required
              />
            </label>

            <label>
              Charging Deadline
              <input
                name="deadline"
                type="datetime-local"
                value={form.deadline}
                onChange={handleChange}
                required
              />
            </label>
          </div>

          {error && (
            <p className="cf-requests-error" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="cf-requests-primary"
          >
            Create Request
          </button>
        </form>
      )}

      <div className="cf-requests-card">
        <div className="cf-requests-toolbar">
          <input
            type="search"
            placeholder="Search requests..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        <div className="cf-requests-table-scroll">
          <table className="cf-requests-table">
            <thead>
              <tr>
                <th>Request ID</th>
                <th>Charger</th>
                <th>Required Energy</th>
                <th>Deadline</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filteredRequests.map((request) => (
                <tr key={request.id}>
                  <td>{request.id}</td>
                  <td>{request.charger}</td>
                  <td>{request.energyKwh} kWh</td>
                  <td>
                    {formatDeadline(request.deadline)}
                  </td>
                  <td>
                    <span
                      className={`cf-request-status ${request.status.toLowerCase()}`}
                    >
                      {request.status}
                    </span>
                  </td>
                </tr>
              ))}

              {filteredRequests.length === 0 && (
                <tr>
                  <td colSpan="5" className="cf-requests-empty">
                    No requests found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="cf-requests-note">
        Demo data only. Requests are not yet saved to
        the backend or processed by the optimizer.
      </p>
    </section>
  );
}
