
import React from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../context/AuthContext";
import "./Profile.css";

export default function Profile() {
  const navigate = useNavigate();
  const { user, isLoading, logout } = useAuth();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  if (isLoading) {
    return (
      <div className="profile-page">
        <p>Loading your profile...</p>
      </div>
    );
  }

  return (
    <div className="profile-page">
      <div className="profile-heading">
        <h1>My Profile</h1>
        <p>Manage your account information</p>
      </div>

      <div className="profile-card">
        <div className="profile-header">
          <div className="profile-avatar">👤</div>

          <div>
            <h2>{user?.name || "User Profile"}</h2>
            <p>ChargeFlow Account</p>
          </div>
        </div>

        <div className="profile-info">
          <div className="profile-field">
            <label>Full Name</label>
            <div>{user?.name || "Not available"}</div>
          </div>

          <div className="profile-field">
            <label>Email Address</label>
            <div>{user?.email || "Not available"}</div>
          </div>

          <div className="profile-field">
            <label>Account Role</label>
            <div>
              {user?.role
                ? user.role.charAt(0).toUpperCase() +
                  user.role.slice(1)
                : "Not available"}
            </div>
          </div>

          <div className="profile-field">
            <label>Account Status</label>
            <div>{user ? "Active" : "Not connected"}</div>
          </div>
        </div>

        <button
          type="button"
          className="profile-logout"
          onClick={handleLogout}
          style={{
            marginTop: "24px",
            padding: "12px 24px",
            border: "none",
            borderRadius: "8px",
            background: "#dc3545",
            color: "#fff",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          Log Out
        </button>
      </div>
    </div>
  );
}
