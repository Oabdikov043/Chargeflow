
import React, { useEffect, useState } from "react";
import { Outlet } from "react-router";
import Header from "../components/header/Header";
import Sidebar from "../components/sidebar/Sidebar";
import "./MainLayout.css";

export default function MainLayout() {
  const [menuOpen, setMenuOpen] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth > 1050
  );

  useEffect(() => {
    const mobileViewport = window.matchMedia("(max-width: 1050px)");
    const handleViewportChange = (event) => {
      setMenuOpen(!event.matches);
    };

    mobileViewport.addEventListener("change", handleViewportChange);
    return () =>
      mobileViewport.removeEventListener("change", handleViewportChange);
  }, []);

  function handleNavigate() {
    if (window.innerWidth <= 1050) {
      setMenuOpen(false);
    }
  }

  return (
    <div className="cf-app">
      <Header
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((prev) => !prev)}
      />

      <div className="cf-layout">
        <Sidebar
          isOpen={menuOpen}
          onNavigate={handleNavigate}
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
