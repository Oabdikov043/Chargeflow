
import React, { useEffect, useState } from "react";
import { apiRequest } from "../services/api";
import { useAuth } from "../context/AuthContext";
import "./SitePowerLimits.css";

function formatKw(value) {
  return `${Number(value).toFixed(1)} kW`;
}

export default function SitePowerLimits() {
  const { user } = useAuth();
  const canEdit = user?.role === "tech_admin";

  const [site, setSite] = useState(null);
  const [points, setPoints] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [newLimit, setNewLimit] = useState("");
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadData() {
    try {
      setPageError("");

      const [siteData, pointsData] = await Promise.all([
        apiRequest("/site"),
        apiRequest("/charge-points"),
      ]);

      setSite(siteData);
      setPoints(pointsData);
    } catch (err) {
      setPageError(
        err.message || "Failed to load power settings."
      );
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function handleEdit(id, limit) {
    if (!canEdit) return;

    setEditingId(id);
    setNewLimit(String(limit));
    setError("");
    setNotice("");
  }

  function handleCancel() {
    setEditingId(null);
    setNewLimit("");
    setError("");
  }

  async function handleSave(event) {
    event.preventDefault();

    if (!canEdit || isSaving || !site) return;

    const limit = Number(newLimit);

    if (
      newLimit.trim() === "" ||
      !Number.isFinite(limit) ||
      limit < 0
    ) {
      setError("Enter a valid non-negative power limit.");
      return;
    }

    setIsSaving(true);
    setError("");
    setNotice("");

    try {
      if (editingId === "site") {
        const reserve = Number(site.building_reserve_kw);

        if (limit <= reserve) {
          throw new Error(
            "Total power must be greater than the building reserve."
          );
        }

        await apiRequest("/site", {
          method: "PUT",
          body: JSON.stringify({
            name: site.name,
            address: site.address,
            max_total_power_kw: limit,
            building_reserve_kw: reserve,
            default_point_limit_kw:
              Number(site.default_point_limit_kw),
          }),
        });
      } else {
        const point = points.find(
          (item) => item.id === editingId
        );

        if (!point) {
          throw new Error("Charging point not found.");
        }

        if (limit > Number(point.max_power_kw)) {
          throw new Error(
            `Limit cannot exceed ${point.max_power_kw} kW.`
          );
        }

        await apiRequest(
          `/power/charge-points/${editingId}/limit`,
          {
            method: "PATCH",
            body: JSON.stringify({
              limit_kw: limit,
              reason: "Updated from ChargeFlow frontend",
            }),
          }
        );
      }

      await loadData();
      handleCancel();

      setNotice(
        "Power limit saved successfully. " +
        "Planner recalculation may be required."
      );
    } catch (err) {
      setError(err.message || "Failed to save limit.");
    } finally {
      setIsSaving(false);
    }
  }

  function renderEditForm(id, maxAllowed) {
    if (editingId !== id) {
      if (!canEdit) return null;

      return (
        <button
          type="button"
          className="site-power-edit-button"
          onClick={() =>
            handleEdit(
              id,
              id === "site"
                ? site.max_total_power_kw
                : points.find((p) => p.id === id)
                    ?.current_limit_kw
            )
          }
        >
          Edit Power Limit
        </button>
      );
    }

    return (
      <form
        className="site-power-edit"
        onSubmit={handleSave}
      >
        <label htmlFor={`limit-${id}`}>
          New Power Limit (kW)
        </label>

        <input
          id={`limit-${id}`}
          type="number"
          min={id === "site" ? "0.1" : "0"}
          max={maxAllowed}
          step="0.1"
          value={newLimit}
          disabled={isSaving}
          onChange={(event) => {
            setNewLimit(event.target.value);
            setError("");
          }}
        />

        {error && (
          <p className="site-power-error" role="alert">
            {error}
          </p>
        )}

        <div className="site-power-actions">
          <button
            type="submit"
            className="site-power-save"
            disabled={isSaving}
          >
            {isSaving ? "Saving..." : "Save Changes"}
          </button>

          <button
            type="button"
            className="site-power-cancel"
            onClick={handleCancel}
            disabled={isSaving}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  if (isLoading) {
    return (
      <section className="site-power-page">
        <h1>Sites & Power Limits</h1>
        <p>Loading real power data...</p>
      </section>
    );
  }

  if (!site) {
    return (
      <section className="site-power-page">
        <h1>Sites & Power Limits</h1>
        <p role="alert">
          {pageError || "Site data is unavailable."}
        </p>
        <button
          type="button"
          onClick={() => {
            setIsLoading(true);
            loadData();
          }}
        >
          Retry
        </button>
      </section>
    );
  }

  const totalPower = Number(site.max_total_power_kw);
  const buildingReserve = Number(
    site.building_reserve_kw
  );
  const evCapacity = totalPower - buildingReserve;

  const configuredCeiling = points.reduce(
    (sum, point) =>
      sum + Number(point.current_limit_kw),
    0
  );

  const exceeded =
    configuredCeiling > evCapacity;

  return (
    <section className="site-power-page">
      <div className="site-power-heading">
        <h1>Sites & Power Limits</h1>
        <p>
          Manage real charging site power constraints
        </p>
      </div>

      <div className="site-power-summary">
        <div className="site-power-stat">
          <span>Total Sites</span>
          <strong>1</strong>
        </div>

        <div className="site-power-stat">
          <span>Total Site Power</span>
          <strong>{formatKw(totalPower)}</strong>
        </div>

        <div className="site-power-stat">
          <span>Available EV Capacity</span>
          <strong>{formatKw(evCapacity)}</strong>
        </div>
      </div>

      {pageError && (
        <p className="site-power-error" role="alert">
          {pageError}
        </p>
      )}

      {notice && (
        <p className="site-power-note" role="status">
          {notice}
        </p>
      )}

      <div className="site-power-grid">
        <article className="site-power-card">
          <div className="site-power-card-header">
            <div>
              <h2>{site.name}</h2>
              <p>{site.address || "Charging Site"}</p>
            </div>

            <span className="site-power-badge success">
              Configured
            </span>
          </div>

          <div className="site-power-values">
            <div>
              <span>Total Power Limit</span>
              <strong>{formatKw(totalPower)}</strong>
            </div>

            <div>
              <span>Building Reserve</span>
              <strong>{formatKw(buildingReserve)}</strong>
            </div>

            <div>
              <span>Available for EV</span>
              <strong>{formatKw(evCapacity)}</strong>
            </div>
          </div>

          {renderEditForm("site")}
        </article>

        <article className="site-power-card">
          <div className="site-power-card-header">
            <div>
              <h2>Charging Infrastructure</h2>
              <p>Configured charging point limits</p>
            </div>

            <span
              className={
                exceeded
                  ? "site-power-badge danger"
                  : "site-power-badge success"
              }
            >
              {exceeded
                ? "Planner Must Constrain"
                : "Within Capacity"}
            </span>
          </div>

          <div className="site-power-values">
            <div>
              <span>Charging Points</span>
              <strong>{points.length}</strong>
            </div>

            <div>
              <span>Sum of Point Limits</span>
              <strong>
                {formatKw(configuredCeiling)}
              </strong>
            </div>

            <div>
              <span>EV Capacity</span>
              <strong>{formatKw(evCapacity)}</strong>
            </div>
          </div>

          {exceeded && (
            <p className="site-power-warning">
              The sum of configured point ceilings exceeds
              the site's EV capacity. These ceilings are
              not simultaneous allocations. The planner
              must enforce the shared power constraint.
            </p>
          )}

          <p className="site-power-note">
            Actual allocated power is not yet available
            from the planner.
          </p>
        </article>
      </div>

      <div className="site-power-heading">
        <h2>Charging Point Power Limits</h2>
        <p>
          Configure individual charging point ceilings
        </p>
      </div>

      <div className="site-power-grid">
        {points.map((point) => {
          const maxPower = Number(point.max_power_kw);
          const currentLimit = Number(
            point.current_limit_kw
          );

          const utilization = maxPower > 0
            ? (currentLimit / maxPower) * 100
            : 0;

          return (
            <article
              key={point.id}
              className="site-power-card"
            >
              <div className="site-power-card-header">
                <div>
                  <h2>{point.code}</h2>
                  <p>{point.location}</p>
                </div>

                <span className="site-power-badge success">
                  {point.status}
                </span>
              </div>

              <div className="site-power-values">
                <div>
                  <span>Maximum Power</span>
                  <strong>
                    {formatKw(maxPower)}
                  </strong>
                </div>

                <div>
                  <span>Current Limit</span>
                  <strong>
                    {formatKw(currentLimit)}
                  </strong>
                </div>

                <div>
                  <span>Limit Headroom</span>
                  <strong>
                    {formatKw(
                      Math.max(0, maxPower - currentLimit)
                    )}
                  </strong>
                </div>
              </div>

              <div className="site-power-usage">
                <div className="site-power-usage-label">
                  <span>Configured Limit / Maximum</span>
                  <strong>
                    {utilization.toFixed(1)}%
                  </strong>
                </div>

                <div className="site-power-progress">
                  <div
                    className="site-power-progress-fill"
                    style={{
                      width: `${
                        Math.min(
                          Math.max(utilization, 0),
                          100
                        )
                      }%`,
                    }}
                  />
                </div>
              </div>

              {renderEditForm(point.id, maxPower)}
            </article>
          );
        })}
      </div>

      <p className="site-power-note">
        Data is loaded from PostgreSQL through the
        ChargeFlow Backend. Configured limits are
        ceilings, not measured power consumption.
        {canEdit
          ? " Power limit changes require planner recalculation."
          : " Editing requires the tech_admin role."}
      </p>
    </section>
  );
}
