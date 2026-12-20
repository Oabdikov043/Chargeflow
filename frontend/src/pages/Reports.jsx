import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./Reports.css";
import { ChargeFlowApi } from "../services/chargeflowApi";
import { useAuth } from "../context/AuthContext";

const n = (value) => Number(value || 0);
export default function Reports() {
  const { user } = useAuth();
  const [period, setPeriod] = useState("all");
  const [charger, setCharger] = useState("all");
  const [points, setPoints] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const staff = user?.role === "operator" || user?.role === "tech_admin";
  const from = period === "all" ? undefined : new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
  const load = useCallback(async () => {
    try { const params = { from, charge_point_id: charger === "all" ? undefined : charger }; setReport(await ChargeFlowApi.reportSummary(params)); setError(""); }
    catch (e) { setError(e.message); }
  }, [from, charger]);
  useEffect(() => { if (staff) { ChargeFlowApi.chargePoints().then(setPoints).catch((e) => setError(e.message)); load(); } }, [staff, load]);
  const sessions = report?.sessions || [];
  const byDay = useMemo(() => Object.entries(sessions.reduce((acc, s) => { const day = new Date(s.started_at).toISOString().slice(0, 10); acc[day] = (acc[day] || 0) + n(s.delivered_kwh); return acc; }, {})).sort(([a], [b]) => a.localeCompare(b)), [sessions]);
  const maxEnergy = Math.max(1, ...byDay.map(([, energy]) => energy));
  function exportCSV() {
    const rows = [["Session ID", "Charger", "Started", "Energy kWh", "Cost", "Status"], ...sessions.map((s) => [s.id, s.charge_point_code, s.started_at, s.delivered_kwh, s.cost, s.status])];
    const csv = rows.map((row) => row.map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a"); const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); link.href = url; link.download = "chargeflow-report.csv"; link.click(); URL.revokeObjectURL(url);
  }
  if (!staff) return <section className="reports-page"><h1>Reports &amp; Analytics</h1><p role="alert">Reports are available to operators and technical administrators.</p></section>;
  return <section className="reports-page"><div className="reports-header"><div><h1>Reports &amp; Analytics</h1><p>Energy consumption and charging performance</p></div><button className="reports-primary" onClick={exportCSV} disabled={!report}>Export CSV</button></div>
    {error && <p role="alert" className="reports-demo">{error}</p>}
    <div className="reports-filters"><label>Period<select value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all">All Time</option><option value="30">Last 30 days</option><option value="7">Last 7 days</option><option value="1">Today</option></select></label><label>Charger<select value={charger} onChange={(e) => setCharger(e.target.value)}><option value="all">All Chargers</option>{points.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select></label></div>
    <div className="reports-stats"><article className="reports-stat"><span>Total Energy Delivered</span><strong>{n(report?.total_energy_kwh).toFixed(2)} kWh</strong></article><article className="reports-stat"><span>Completed Sessions</span><strong>{n(report?.completed_sessions)}</strong></article><article className="reports-stat"><span>Fulfilled Requests</span><strong>{n(report?.fulfilled_requests)}</strong></article><article className="reports-stat"><span>Estimated Energy Cost</span><strong>{report?.tariff?.currency || "EUR"} {n(report?.estimated_cost).toFixed(2)}</strong></article></div>
    <div className="reports-panel"><h2>Energy Delivered by Day</h2>{byDay.length === 0 ? <p>No data for the selected filters.</p> : <div className="reports-chart">{byDay.map(([day, energy]) => <div className="reports-bar-item" key={day}><span>{energy.toFixed(1)} kWh</span><div className="reports-bar-track"><div className="reports-bar" style={{ height: `${energy / maxEnergy * 100}%` }} /></div><small>{day.slice(5)}</small></div>)}</div>}</div>
    <div className="reports-panel"><h2>Charging Session Report</h2><div className="reports-table-scroll"><table className="reports-table"><thead><tr><th>Session</th><th>Charger</th><th>Date</th><th>Energy</th><th>Cost</th><th>Status</th></tr></thead><tbody>{sessions.map((s) => <tr key={s.id}><td>#{s.id}</td><td>{s.charge_point_code}</td><td>{new Date(s.started_at).toLocaleString("bg-BG")}</td><td>{n(s.delivered_kwh).toFixed(1)} kWh</td><td>{report?.tariff?.currency || "EUR"} {n(s.cost).toFixed(2)}</td><td>{s.status}</td></tr>)}{sessions.length === 0 && <tr><td colSpan="6">No matching sessions.</td></tr>}</tbody></table></div></div>
  </section>;
}
