import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./Sessions.css";
import { ChargeFlowApi } from "../services/chargeflowApi";
import { useAuth } from "../context/AuthContext";

const label = { active: "Charging", completed: "Completed", interrupted: "Interrupted" };
export default function Sessions() {
  const { user } = useAuth();
  const staff = user?.role === "operator" || user?.role === "tech_admin";
  const [sessions, setSessions] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progressValues, setProgressValues] = useState({});
  const load = useCallback(async () => { try { setSessions(await ChargeFlowApi.sessions()); setError(""); } catch (e) { setError(e.message); } }, []);
  useEffect(() => { load(); }, [load]);
  const active = sessions.filter((s) => s.status === "active");
  const completed = sessions.filter((s) => s.status === "completed");
  const totalEnergy = sessions.reduce((sum, s) => sum + Number(s.delivered_kwh), 0);
  const activePower = active.reduce((sum, s) => sum + Number(s.current_power_kw), 0);
  const filtered = useMemo(() => sessions.filter((s) => `${s.id} ${s.request_id} ${s.charge_point_code}`.toLowerCase().includes(search.toLowerCase()) && (statusFilter === "All" || label[s.status] === statusFilter)), [sessions, search, statusFilter]);
  async function finish(action, id, ...args) { setBusy(true); setError(""); try { await action(id, ...args); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function saveProgress(session) {
    const values = progressValues[session.id] || {};
    setBusy(true); setError("");
    try {
      await ChargeFlowApi.updateSessionProgress(session.id, {
        delivered_kwh: Number(values.delivered ?? session.delivered_kwh),
        current_power_kw: Number(values.power ?? session.current_power_kw),
      });
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const date = (value) => value ? new Date(value).toLocaleString("bg-BG", { dateStyle: "short", timeStyle: "short" }) : "—";
  const duration = (s) => { const mins = Math.max(0, Math.floor(((s.ended_at ? Date.parse(s.ended_at) : Date.now()) - Date.parse(s.started_at)) / 60000)); return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`; };
  return <section className="cf-sessions-page"><div className="cf-sessions-heading"><h1>Charging Sessions</h1><p>Monitor charging activity and energy delivery</p></div>
    <div className="cf-sessions-stats"><div className="cf-sessions-stat"><span>Active Sessions</span><strong>{active.length}</strong></div><div className="cf-sessions-stat"><span>Completed</span><strong>{completed.length}</strong></div><div className="cf-sessions-stat"><span>Energy Delivered</span><strong>{totalEnergy.toFixed(1)} kWh</strong></div><div className="cf-sessions-stat"><span>Current Power</span><strong>{activePower.toFixed(1)} kW</strong></div></div>
    {error && <p role="alert" className="cf-requests-error">{error}</p>}
    <div className="cf-sessions-panel"><div className="cf-sessions-toolbar"><input type="search" placeholder="Search sessions..." value={search} onChange={(e) => setSearch(e.target.value)} /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option>All</option><option>Charging</option><option>Completed</option><option>Interrupted</option></select></div><div className="cf-sessions-list">{filtered.map((s) => { const pct = s.target_kwh ? Math.min(100, Number(s.delivered_kwh) / Number(s.target_kwh) * 100) : 0; const values = progressValues[s.id] || {}; return <article key={s.id} className="cf-session-card"><div className="cf-session-top"><div><h2>Session #{s.id}</h2><p>{s.charge_point_code}</p></div><span className={`cf-session-status ${(label[s.status] || s.status).toLowerCase()}`}>{label[s.status] || s.status}</span></div><div className="cf-session-details"><div><span>Request</span><strong>#{s.request_id}</strong></div><div><span>Current Power</span><strong>{Number(s.current_power_kw).toFixed(1)} kW</strong></div><div><span>Duration</span><strong>{duration(s)}</strong></div><div><span>Started</span><strong>{date(s.started_at)}</strong></div></div><div className="cf-session-energy"><div className="cf-session-energy-heading"><span>Energy Delivered</span><strong>{Number(s.delivered_kwh).toFixed(1)} / {Number(s.target_kwh).toFixed(1)} kWh</strong></div><div className="cf-session-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><div className="cf-session-progress-fill" style={{ width: `${pct}%` }} /></div><p>{pct.toFixed(1)}% completed · estimated cost {Number(s.estimated_cost).toFixed(2)}</p></div>{s.ended_at && <p className="cf-session-ended">Ended: {date(s.ended_at)}</p>}{staff && s.status === "active" && <><form onSubmit={(event) => { event.preventDefault(); saveProgress(s); }}><label>Delivered energy (kWh)<input aria-label={`Delivered energy for session ${s.id}`} type="number" min={s.delivered_kwh} max={s.target_kwh} step="0.1" value={values.delivered ?? s.delivered_kwh} onChange={(e) => setProgressValues((prev) => ({ ...prev, [s.id]: { ...prev[s.id], delivered: e.target.value } }))} required /></label><label>Current power (kW)<input aria-label={`Current power for session ${s.id}`} type="number" min="0" step="0.1" value={values.power ?? s.current_power_kw} onChange={(e) => setProgressValues((prev) => ({ ...prev, [s.id]: { ...prev[s.id], power: e.target.value } }))} required /></label><button disabled={busy}>Save progress</button></form><div><button disabled={busy} onClick={() => finish(ChargeFlowApi.completeSession, s.id)}>Complete</button> <button disabled={busy} onClick={() => finish(ChargeFlowApi.interruptSession, s.id, "Operator interrupted")}>Interrupt</button></div></>}</article>; })}{filtered.length === 0 && <p className="cf-sessions-empty">No sessions found.</p>}</div></div>
  </section>;
}
