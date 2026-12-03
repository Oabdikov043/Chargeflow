
import React, { useState } from "react";
import "./SitePowerLimits.css";

const initialSites = [
  {
    id: 1,
    name: "Sofia - Center",
    limitKw: 40,
    allocatedKw: 12,
  },
  {
    id: 2,
    name: "Sofia - South",
    limitKw: 80,
    allocatedKw: 35,
  },
  {
    id: 3,
    name: "Sofia - North",
    limitKw: 30,
    allocatedKw: 0,
  },
  {
    id: 4,
    name: "Sofia - West",
    limitKw: 120,
    allocatedKw: 0,
  },
];

export default function SitePowerLimits() {
  const [sites, setSites] = useState(initialSites);
  const [editingId, setEditingId] = useState(null);
  const [newLimit, setNewLimit] = useState("");
  const [error, setError] = useState("");

  const totalLimit = sites.reduce(
    (sum, site) => sum + site.limitKw,
    0
  );

  const totalAllocated = sites.reduce(
    (sum, site) => sum + site.allocatedKw,
    0
  );

  function handleEdit(site) {
    setEditingId(site.id);
    setNewLimit(String(site.limitKw));
    setError("");
  }

  function handleCancel() {
    setEditingId(null);
    setNewLimit("");
    setError("");
  }

  function handleSave(event, id) {
    event.preventDefault();

    const limit = Number(newLimit);

    if (
      newLimit.trim() === "" ||
      !Number.isFinite(limit) ||
      limit <= 0
    ) {
      setError("Enter a valid power limit greater than 0.");
      return;
    }

    setSites((prev) =>
      prev.map((site) =>
        site.id === id
          ? { ...site, limitKw: limit }
          : site
      )
    );

    handleCancel();
  }

  return (
    <section className="site-power-page">
      <div className="site-power-heading">
        <h1>Sites & Power Limits</h1>
        <p>Manage charging site power constraints</p>
      </div>

      <div className="site-power-summary">
        <div className="site-power-stat">
          <span>Total Sites</span>
          <strong>{sites.length}</strong>
        </div>

        <div className="site-power-stat">
          <span>Total Power Limits</span>
          <strong>{totalLimit} kW</strong>
        </div>

        <div className="site-power-stat">
          <span>Demo Allocated Power</span>
          <strong>{totalAllocated} kW</strong>
        </div>
      </div>

      <div className="site-power-grid">
        {sites.map((site) => {
          const utilization =
            (site.allocatedKw / site.limitKw) * 100;

          const available = Math.max(
            0,
            site.limitKw - site.allocatedKw
          );

          const isOverLimit =
            site.allocatedKw > site.limitKw;

          return (
            <article
              key={site.id}
              className="site-power-card"
            >
              <div className="site-power-card-header">
                <div>
                  <h2>{site.name}</h2>
                  <p>Charging Site</p>
                </div>

                <span
                  className={
                    isOverLimit
                      ? "site-power-badge danger"
                      : "site-power-badge success"
                  }
                >
                  {isOverLimit
                    ? "Over Limit"
                    : "Within Limit"}
                </span>
              </div>

              <div className="site-power-values">
                <div>
                  <span>Power Limit</span>
                  <strong>{site.limitKw} kW</strong>
                </div>

                <div>
                  <span>Allocated Power</span>
                  <strong>{site.allocatedKw} kW</strong>
                </div>

                <div>
                  <span>Available Power</span>
                  <strong>{available.toFixed(1)} kW</strong>
                </div>
              </div>

              <div className="site-power-usage">
                <div className="site-power-usage-label">
                  <span>Power Utilization</span>
                  <strong>{utilization.toFixed(1)}%</strong>
                </div>

                <div className="site-power-progress">
                  <div
                    className={
                      isOverLimit
                        ? "site-power-progress-fill over"
                        : "site-power-progress-fill"
                    }
                    style={{
                      width: `${Math.min(utilization, 100)}%`,
                    }}
                  />
                </div>
              </div>

              {isOverLimit && (
                <p className="site-power-warning">
                  Warning: allocated power exceeds the
                  configured limit. Backend replanning
                  will be required.
                </p>
              )}

              {editingId === site.id ? (
                <form
                  className="site-power-edit"
                  onSubmit={(event) =>
                    handleSave(event, site.id)
                  }
                >
                  <label htmlFor={`limit-${site.id}`}>
                    New Power Limit (kW)
                  </label>

                  <input
                    id={`limit-${site.id}`}
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={newLimit}
                    onChange={(event) => {
                      setNewLimit(event.target.value);
                      setError("");
                    }}
                  />

                  {error && (
                    <p className="site-power-error">
                      {error}
                    </p>
                  )}

                  <div className="site-power-actions">
                    <button
                      type="submit"
                      className="site-power-save"
                    >
                      Save Changes
                    </button>

                    <button
                      type="button"
                      className="site-power-cancel"
                      onClick={handleCancel}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="site-power-edit-button"
                  onClick={() => handleEdit(site)}
                >
                  Edit Power Limit
                </button>
              )}
            </article>
          );
        })}
      </div>

      <p className="site-power-note">
        Demo data only. Site limits and allocated power
        are not yet connected to the backend or planner.
      </p>
    </section>
  );
}
