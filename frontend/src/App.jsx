
import React from "react";
import { Routes, Route } from "react-router";

import MainLayout from "./layouts/MainLayout";
import ProtectedRoute from "./components/ProtectedRoute";

import Login from "./pages/Login";
import Register from "./pages/Register";
import Profile from "./pages/Profile";
import Chargers from "./pages/Chargers";
import SitePowerLimits from "./pages/SitePowerLimits";
import Requests from "./pages/Request";
import Sessions from "./pages/Sessions";
import Dashboard from "./pages/Dashboard";
import Simulation from "./pages/Simulation";
import Reports from "./pages/Reports";

function Page({ title }) {
  return (
    <section className="cf-page">
      <h1>{title}</h1>
      <p>This page will be developed soon.</p>
    </section>
  );
}

export default function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      {/* Protected routes */}
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="chargers" element={<Chargers />} />
          <Route path="requests" element={<Requests />} />
          <Route path="sessions" element={<Sessions />} />
          <Route path="simulation" element={<Simulation />} />
          <Route path="reports" element={<Reports />} />
          <Route path="profile" element={<Profile />} />
          <Route path="sites" element={<SitePowerLimits />} />
        </Route>
      </Route>

      <Route path="*" element={<Page title="Page not found" />} />
    </Routes>
  );
}
