
import React, { useState } from "react";
import { Outlet } from "react-router";
import Header from "../components/header/Header";
import Sidebar from "../components/sidebar/Sidebar";
import "./MainLayout.css";

export default function MainLayout() {
  const [menuOpen, setMenuOpen] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth > 1050
  );

  return (
    <div className="cf-app">
      <Header
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((prev) => !prev)}
      />

      <div className="cf-layout">
        <Sidebar
          isOpen={menuOpen}
          onNavigate={() => setMenuOpen(false)}
        />

        {menuOpen && (
          <button
            type="button"
            className="cf-sidebar-backdrop"
            aria-label="Close sidebar"
            onClick={() => setMenuOpen(false)}
          />
        )}

        <main className="cf-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
