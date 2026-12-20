
import React, { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../services/api";
import { useAuth } from "../context/AuthContext";
import "./Chargers.css";

const emptyForm = {
  name: "",
  location: "",
  power: "",
};

const statusLabels = {
  available: "Available",
  charging: "Charging",
  faulted: "Faulted",
  offline: "Offline",
};

function normalizeCharger(point) {
  return {
    id: point.id,
    name: point.code,
    location: point.location,
    power: Number(point.max_power_kw),
    currentLimit: Number(point.current_limit_kw),
    connectorType: point.connector_type || "Type 2",
    status: String(point.status || "offline").toLowerCase(),
  };
}

export default function Chargers() {
  const { user } = useAuth();
  const canManage = user?.role === "tech_admin";

  const [chargers, setChargers] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);

  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadChargers = useCallback(async () => {
    try {
      setPageError("");

      const data = await apiRequest("/charge-points");

      if (!Array.isArray(data)) {
        throw new Error("Unexpected charger response.");
      }

      setChargers(data.map(normalizeCharger));
    } catch (err) {
      setPageError(err.message || "Failed to load chargers.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChargers();
  }, [loadChargers]);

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
    if (!canManage) return;

    setForm(emptyForm);
    setEditingId(null);
    setError("");
    setShowForm(true);
  }

  function handleEdit(charger) {
    if (!canManage) return;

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

  async function handleSubmit(e) {
    e.preventDefault();

    if (!canManage || isSaving) return;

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

    const existing = chargers.find(
      (charger) => charger.id === editingId
    );

    // Keep the existing current power limit when editing,
    // unless the new maximum requires it to be lowered.
    const currentLimit = existing
      ? Math.min(existing.currentLimit, power)
      : power;

    const payload = {
      code: name,
      location,
      connector_type: existing?.connectorType || "Type 2",
      max_power_kw: power,
      current_limit_kw: currentLimit,
      status: existing?.status || "available",
    };

    setIsSaving(true);
    setError("");

    try {
      if (editingId !== null) {
        await apiRequest(`/charge-points/${editingId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest("/charge-points", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }

      await loadChargers();
      resetForm();
    } catch (err) {
      setError(err.message || "Failed to save charger.");
    } finally {
      setIsSaving(false);
    }
  }

  const totalChargers = chargers.length;

  const availableChargers = chargers.filter(
    (charger) => charger.status === "available"
  ).length;

  const chargingChargers = chargers.filter(
    (charger) => charger.status === "charging"
  ).length;

  return (
    <div className="chargers-page">
      <div className="chargers-header">
        <div>
          <h1>Charging Stations</h1>
          <p>Manage your charging infrastructure</p>
        </div>

        {canManage && (
          <button
            type="button"
            className="primary-btn"
            onClick={showForm ? resetForm : handleAdd}
            disabled={isSaving}
          >
            {showForm ? "Cancel" : "+ Add Charger"}
          </button>
        )}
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

      {pageError && (
        <p className="charger-form-error" role="alert">
          {pageError}
          {" "}
          <button type="button" onClick={loadChargers}>
            Retry
          </button>
        </p>
      )}

      {showForm && canManage && (
        <form
          className="charger-form"
          onSubmit={handleSubmit}
        >
          <h2>
            {editingId !== null
              ? "Edit Charger"
              : "Add New Charger"}
          </h2>

          <label htmlFor="charger-name">
            Charger Code
          </label>
          <input
            id="charger-name"
            name="name"
            placeholder="e.g. AC-06"
            value={form.name}
            onChange={handleChange}
            required
            disabled={isSaving}
          />

          <label htmlFor="charger-location">
            Location
          </label>
          <input
            id="charger-location"
            name="location"
            placeholder="Location"
            value={form.location}
            onChange={handleChange}
            required
            disabled={isSaving}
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
            disabled={isSaving}
          />

          {error && (
            <p className="charger-form-error" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="primary-btn"
            disabled={isSaving}
          >
            {isSaving
              ? "Saving..."
              : editingId !== null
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
            <option value="available">Available</option>
            <option value="charging">Charging</option>
            <option value="faulted">Faulted</option>
            <option value="offline">Offline</option>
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
                {canManage && <th>Actions</th>}
              </tr>
            </thead>

            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={canManage ? 5 : 4}>
                    Loading charging stations...
                  </td>
                </tr>
              ) : (
                <>
                  {filteredChargers.map((charger) => (
                    <tr key={charger.id}>
                      <td>{charger.name}</td>
                      <td>{charger.location}</td>
                      <td>{charger.power} kW</td>
                      <td>
                        <span
                          className={`status-badge ${charger.status}`}
                        >
                          {statusLabels[charger.status] ||
                            charger.status}
                        </span>
                      </td>

                      {canManage && (
                        <td>
                          <div className="charger-actions">
                            <button
                              type="button"
                              className="charger-action-btn charger-edit-btn"
                              onClick={() => handleEdit(charger)}
                            >
                              Edit
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}

                  {filteredChargers.length === 0 && (
                    <tr>
                      <td colSpan={canManage ? 5 : 4}>
                        {pageError
                          ? "Unable to load chargers."
                          : "No chargers found."}
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="demo-notice">
        Charging stations are loaded from the ChargeFlow
        backend.
        {!canManage &&
          " Charger management requires the tech_admin role."}
      </p>
    </div>
  );
}
