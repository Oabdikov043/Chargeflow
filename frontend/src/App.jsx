
import React from "react";
import { Routes, Route } from "react-router";
import MainLayout from "./layouts/MainLayout";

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
      <Route path="/" element={<MainLayout />}>
        <Route index element={<Page title="Dashboard" />} />
        <Route path="chargers" element={<Page title="Chargers" />} />
        <Route path="requests" element={<Page title="Requests" />} />
        <Route path="sessions" element={<Page title="Sessions" />} />
        <Route path="simulation" element={<Page title="Simulation" />} />
        <Route path="reports" element={<Page title="Reports" />} />
        <Route path="*" element={<Page title="Page not found" />} />
      </Route>
    </Routes>
  );
}
