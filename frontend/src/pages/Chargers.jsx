
import React, { useState } from "react";
import "./Chargers.css";

const initialChargers = [
  {
    id: 1,
    name: "Charger AC-01",
    location: "Sofia - Center",
    power: 22,
    status: "Available",
  },
  {
    id: 2,
    name: "Charger DC-01",
    location: "Sofia - South",
    power: 50,
    status: "Charging",
  },
  {
    id: 3,
    name: "Charger AC-02",
    location: "Sofia - North",
    power: 11,
    status: "Available",
  },
  {
    id: 4,
    name: "Charger DC-02",
    location: "Sofia - West",
    power: 150,
    status: "Faulted",
  },
];

export default function Chargers() {
  const [chargers, setChargers] = useState(initialChargers);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    name: "",
    location: "",
    power: "",
  });

  const filteredChargers = chargers.filter((charger) => {
    const matchesSearch =
      `${charger.name} ${charger.location}`
        .toLowerCase()
        .includes(search.toLowerCase());

    const matchesStatus =
      statusFilter === "All" ||
      charger.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  function handleChange(e) {
    setForm({
      ...form,
      [e.target.name]: e.target.value,
    });
  }

  function handleSubmit(e) {
    e.preventDefault();

    const newCharger = {
      id: crypto.randomUUID(),
      name: form.name.trim(),
      location: form.location.trim(),
      power: Number(form.power),
      status: "Available",
    };

    setChargers([...chargers, newCharger]);

    setForm({
      name: "",
      location: "",
      power: "",
    });

    setShowForm(false);
  }

  return (
    <div className="chargers-page">
      <div className="chargers-header">
        <div>
          <h1>Charging Stations</h1>
          <p>Manage your charging infrastructure</p>
        </div>

        <button
          className="primary-btn"
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? "Cancel" : "+ Add Charger"}
        </button>
      </div>

      <div className="chargers-stats">
        <div className="stat-card">
          <span>Total Chargers</span>
          <h2>{chargers.length}</h2>
        </div>

        <div className="stat-card">
          <span>Available</span>
          <h2>
            {chargers.filter(
              (c) => c.status === "Available"
            ).length}
          </h2>
        </div>

        <div className="stat-card">
          <span>Charging</span>
          <h2>
            {chargers.filter(
              (c) => c.status === "Charging"
            ).length}
          </h2>
        </div>
      </div>

      {showForm && (
        <form className="charger-form" onSubmit={handleSubmit}>
          <h2>Add New Charger</h2>

          <input
            name="name"
            placeholder="Charger name"
            value={form.name}
            onChange={handleChange}
            required
          />

          <input
            name="location"
            placeholder="Location"
            value={form.location}
            onChange={handleChange}
            required
          />

          <input
            name="power"
            type="number"
            min="0.1"
            step="0.1"
            placeholder="Maximum power (kW)"
            value={form.power}
            onChange={handleChange}
            required
          />

          <button type="submit" className="primary-btn">
            Save Charger
          </button>
        </form>
      )}

      <div className="chargers-container">
        <div className="chargers-filters">
          <input
            type="search"
            placeholder="Search chargers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Available">Available</option>
            <option value="Charging">Charging</option>
            <option value="Faulted">Faulted</option>
          </select>
        </div>

        <div className="chargers-table-wrapper">
          <table className="chargers-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Location</th>
                <th>Max Power</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filteredChargers.map((charger) => (
                <tr key={charger.id}>
                  <td>{charger.name}</td>
                  <td>{charger.location}</td>
                  <td>{charger.power} kW</td>
                  <td>
                    <span
                      className={`status-badge ${charger.status.toLowerCase()}`}
                    >
                      {charger.status}
                    </span>
                  </td>
                </tr>
              ))}

              {filteredChargers.length === 0 && (
                <tr>
                  <td colSpan="4">No chargers found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="demo-notice">
        Demo data – changes are not saved to the backend.
      </p>
    </div>
  );
}
