
import React from "react";
import { Link } from "react-router";
import { useAuth } from "../../context/AuthContext";
import "./Header.css";

export default function Header({ menuOpen, onMenuToggle }) {
  const { user, isPreview } = useAuth();

  const displayName = user?.name || "User";

  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <header className="cf-header">
      <div className="cf-header-container">
        <button
          type="button"
          className="cf-menu-button"
          aria-label="Toggle navigation"
          aria-controls="cf-sidebar"
          aria-expanded={menuOpen}
          onClick={onMenuToggle}
        >
          {menuOpen ? "✕" : "☰"}
        </button>

        <Link to="/" className="cf-logo">
          <span className="cf-logo-icon">⚡</span>
          <span>ChargeFlow</span>
        </Link>

        <div className="cf-header-right">
          {isPreview && (
            <span className="cf-demo-badge">
              Demo
            </span>
          )}

          <Link
            to="/profile"
            className="cf-avatar"
            aria-label={`My profile - ${displayName}`}
            title={displayName}
          >
            {initials}
          </Link>
        </div>
      </div>
    </header>
  );
}
