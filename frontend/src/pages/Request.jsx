import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./Request.css";
import { ChargeFlowApi, isStaff } from "../services/chargeflowApi";
import { useAuth } from "../context/AuthContext";

const emptyForm = { charger: "", energyKwh: "", deadline: "" };
const statusNames = { submitted: "Pending", accepted: "Scheduled", in_progress: "Charging", completed: "Completed", cancelled: "Cancelled", rejected: "Rejected", interrupted: "Interrupted" };

export default function Requests() {
  const { user } = useAuth();
  const staff = isStaff(user);
  const [requests, setRequests] = useState([]);
  const [chargers, setChargers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [requestRows, pointRows] = await Promise.all([ChargeFlowApi.requests(), ChargeFlowApi.chargePoints()]);
      setRequests(requestRows);
      setChargers(pointRows);
      setError("");
    } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => requests.filter((r) => {
    const text = `${r.id} ${r.charge_point_code || ""}`.toLowerCase();
    return text.includes(search.toLowerCase()) && (statusFilter === "All" || statusNames[r.status] === statusFilter);
  }), [requests, search, statusFilter]);
  const pending = requests.filter((r) => r.status === "submitted").length;
  const scheduled = requests.filter((r) => ["accepted", "in_progress"].includes(r.status)).length;

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await ChargeFlowApi.createRequest({ charge_point_id: Number(form.charger), energy_kwh: Number(form.energyKwh), deadline_at: new Date(form.deadline).toISOString() });
      setForm(emptyForm); setShowForm(false); await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function transition(action, id, ...args) {
    setBusy(true); setError("");
    try { await action(id, ...args); await load(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const date = (value) => new Date(value).toLocaleString("bg-BG", { dateStyle: "short", timeStyle: "short" });

  return <section className="cf-requests-page">
    <div className="cf-requests-heading"><div><h1>Charging Requests</h1><p>Manage and monitor charging requests</p></div><button type="button" className="cf-requests-primary" onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancel" : "+ New Request"}</button></div>
    <div className="cf-requests-stats"><div className="cf-requests-stat"><span>Total Requests</span><strong>{requests.length}</strong></div><div className="cf-requests-stat"><span>Pending</span><strong>{pending}</strong></div><div className="cf-requests-stat"><span>Scheduled</span><strong>{scheduled}</strong></div></div>
    {showForm && <form className="cf-requests-card" onSubmit={submit}><h2>Create Charging Request</h2><div className="cf-requests-form-grid"><label>Charging Point<select value={form.charger} onChange={(e) => setForm({ ...form, charger: e.target.value })} required><option value="">Select charger</option>{chargers.map((cp) => <option key={cp.id} value={cp.id}>{cp.code} · {cp.location} ({cp.status})</option>)}</select></label><label>Required Energy (kWh)<input type="number" min="0.1" step="0.1" value={form.energyKwh} onChange={(e) => setForm({ ...form, energyKwh: e.target.value })} required /></label><label>Charging Deadline<input type="datetime-local" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} required /></label></div><button className="cf-requests-primary" disabled={busy}>Create Request</button></form>}
    {error && <p className="cf-requests-error" role="alert">{error}</p>}
    <div className="cf-requests-card"><div className="cf-requests-toolbar"><input type="search" placeholder="Search requests..." value={search} onChange={(e) => setSearch(e.target.value)} /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option>All</option>{Object.values(statusNames).map((s) => <option key={s}>{s}</option>)}</select></div><div className="cf-requests-table-scroll"><table className="cf-requests-table"><thead><tr><th>Request ID</th><th>Charger</th><th>Required Energy</th><th>Deadline</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map((r) => <tr key={r.id}><td>#{r.id}</td><td>{r.charge_point_code}</td><td>{Number(r.energy_kwh).toFixed(1)} kWh</td><td>{date(r.deadline_at)}</td><td><span className={`cf-request-status ${(statusNames[r.status] || r.status).toLowerCase()}`}>{statusNames[r.status] || r.status}</span></td><td>{staff && r.status === "submitted" && <><button disabled={busy} onClick={() => transition(ChargeFlowApi.acceptRequest, r.id, r.feasibility !== "feasible")}>Accept</button> <button disabled={busy} onClick={() => transition(ChargeFlowApi.rejectRequest, r.id, "Rejected by operator")}>Reject</button></>}{staff && r.status === "accepted" && <button disabled={busy} onClick={() => transition(ChargeFlowApi.startRequest, r.id)}>Start</button>}{!staff && ["submitted", "accepted"].includes(r.status) && <button disabled={busy} onClick={() => transition(ChargeFlowApi.cancelRequest, r.id)}>Cancel</button>}</td></tr>)}{filtered.length === 0 && <tr><td colSpan="6" className="cf-requests-empty">No requests found.</td></tr>}</tbody></table></div></div>
  </section>;
}
