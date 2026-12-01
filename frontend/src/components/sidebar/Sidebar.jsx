
import React from "react";
import { NavLink } from "react-router";
import "./Sidebar.css";

const menuItems = [
  { path: "/", label: "Dashboard", icon: "📊" },
  { path: "/chargers", label: "Chargers", icon: "🔌" },
  { path: "/requests", label: "Requests", icon: "📋" },
  { path: "/sessions", label: "Sessions", icon: "🔋" },
  { path: "/simulation", label: "Simulation", icon: "▶️" },
  { path: "/reports", label: "Reports", icon: "📈" },
  { path: "/sites", label: "Sites & Power", icon: "⚡" },
];

export default function Sidebar({ isOpen, onNavigate }) {
  return (
    <aside
      id="cf-sidebar"
      className={`cf-sidebar ${isOpen ? "cf-sidebar-open" : "cf-sidebar-collapsed"}`}
    >
      <p className="cf-sidebar-title">MANAGEMENT</p>

      <nav className="cf-sidebar-nav">
        {menuItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === "/"}
            onClick={onNavigate}
            className={({ isActive }) =>
              `cf-sidebar-link ${isActive ? "cf-sidebar-active" : ""}`
            }
          >
            <span>{item.icon}</span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
