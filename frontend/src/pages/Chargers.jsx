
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

const emptyForm = {
  name: "",
  location: "",
  power: "",
};

export default function Chargers() {
  const [chargers, setChargers] = useState(initialChargers);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");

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

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    setError("");
  }

  function handleAdd() {
    setForm(emptyForm);
    setEditingId(null);
    setError("");
    setShowForm(true);
  }

  function handleEdit(charger) {
    setForm({
      name: charger.name,
      location: charger.location,
      power: String(charger.power),
    });

    setEditingId(charger.id);
    setError("");
    setShowForm(true);
  }

  function handleChange(e) {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));

    setError("");
  }

  function handleSubmit(e) {
    e.preventDefault();

    const name = form.name.trim();
    const location = form.location.trim();
    const power = Number(form.power);

    if (
      !name ||
      !location ||
      !form.power ||
      !Number.isFinite(power) ||
      power <= 0
    ) {
      setError("Please enter valid charger information.");
      return;
    }

    if (editingId !== null) {
      // Update existing charger
      setChargers((prev) =>
        prev.map((charger) =>
          charger.id === editingId
            ? {
                ...charger,
                name,
                location,
                power,
              }
            : charger
        )
      );
    } else {
      // Create new charger
      const newCharger = {
        id: crypto.randomUUID(),
        name,
        location,
        power,
        status: "Available",
      };

      setChargers((prev) => [...prev, newCharger]);
    }

    resetForm();
  }

  function handleDelete(charger) {
    const confirmed = window.confirm(
      `Are you sure you want to delete ${charger.name}?`
    );

    if (!confirmed) {
      return;
    }

    setChargers((prev) =>
      prev.filter((item) => item.id !== charger.id)
    );

    if (editingId === charger.id) {
      resetForm();
    }
  }

  const totalChargers = chargers.length;

  const availableChargers = chargers.filter(
    (charger) => charger.status === "Available"
  ).length;

  const chargingChargers = chargers.filter(
    (charger) => charger.status === "Charging"
  ).length;

  return (
    <div className="chargers-page">
      <div className="chargers-header">
        <div>
          <h1>Charging Stations</h1>
          <p>Manage your charging infrastructure</p>
        </div>

        <button
          type="button"
          className="primary-btn"
          onClick={showForm ? resetForm : handleAdd}
        >
          {showForm ? "Cancel" : "+ Add Charger"}
        </button>
      </div>

      <div className="chargers-stats">
        <div className="stat-card">
          <span>Total Chargers</span>
          <h2>{totalChargers}</h2>
        </div>

        <div className="stat-card">
          <span>Available</span>
          <h2>{availableChargers}</h2>
        </div>

        <div className="stat-card">
          <span>Charging</span>
          <h2>{chargingChargers}</h2>
        </div>
      </div>

      {showForm && (
        <form
          className="charger-form"
          onSubmit={handleSubmit}
        >
          <h2>
            {editingId !== null
              ? "Edit Charger"
              : "Add New Charger"}
          </h2>

          <label htmlFor="charger-name">Charger Name</label>
          <input
            id="charger-name"
            name="name"
            placeholder="Charger name"
            value={form.name}
            onChange={handleChange}
            required
          />

          <label htmlFor="charger-location">Location</label>
          <input
            id="charger-location"
            name="location"
            placeholder="Location"
            value={form.location}
            onChange={handleChange}
            required
          />

          <label htmlFor="charger-power">
            Maximum Power (kW)
          </label>
          <input
            id="charger-power"
            name="power"
            type="number"
            min="0.1"
            step="0.1"
            placeholder="Maximum power"
            value={form.power}
            onChange={handleChange}
            required
          />

          {error && (
            <p className="charger-form-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="primary-btn">
            {editingId !== null
              ? "Save Changes"
              : "Save Charger"}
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
                <th>Actions</th>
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

                  <td>
                    <div className="charger-actions">
                      <button
                        type="button"
                        className="charger-action-btn charger-edit-btn"
                        onClick={() => handleEdit(charger)}
                      >
                        Edit
                      </button>

                      <button
                        type="button"
                        className="charger-action-btn charger-delete-btn"
                        onClick={() => handleDelete(charger)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {filteredChargers.length === 0 && (
                <tr>
                  <td colSpan="5">No chargers found.</td>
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
