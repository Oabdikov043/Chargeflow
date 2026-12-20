
import React from "react";
import { Routes, Route, Navigate } from "react-router";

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

function PageNotFound() {
  return (
    <section className="cf-page">
      <h1>404 - Page Not Found</h1>
      <p>The page you are looking for does not exist.</p>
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
          {/* Dashboard */}
          <Route index element={<Dashboard />} />
          <Route path="dashboard" element={<Dashboard />} />

          {/* Chargers management */}
          <Route path="chargers" element={<Chargers />} />
          <Route path="sites" element={<SitePowerLimits />} />

          {/* Charging requests and sessions */}
          <Route path="requests" element={<Requests />} />
          <Route path="sessions" element={<Sessions />} />

          {/* Simulation and reports */}
          <Route path="simulation" element={<Simulation />} />
          <Route path="reports" element={<Reports />} />

          {/* User profile */}
          <Route path="profile" element={<Profile />} />
        </Route>
      </Route>

      {/* Unknown routes */}
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
}
