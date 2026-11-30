
import React from "react";
import { Link } from "react-router";
import "./Header.css";

export default function Header({ menuOpen, onMenuToggle }) {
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
          <span className="cf-demo-badge">Demo</span>
          <Link to="/profile" className="cf-avatar" aria-label="My profile">U</Link>
        </div>
      </div>
    </header>
  );
}
