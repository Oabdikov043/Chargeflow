
import React from "react";
import "./Profile.css";

export default function Profile() {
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
            <h2>User Profile</h2>
            <p>ChargeFlow Account</p>
          </div>
        </div>

        <div className="profile-info">
          <div className="profile-field">
            <label>Full Name</label>
            <div>Not available</div>
          </div>

          <div className="profile-field">
            <label>Email Address</label>
            <div>Not available</div>
          </div>

          <div className="profile-field">
            <label>Account Role</label>
            <div>Not available</div>
          </div>

          <div className="profile-field">
            <label>Account Status</label>
            <div>Not connected</div>
          </div>
        </div>

        <p className="profile-notice">
          Account information will be available after
          authentication is connected to the backend.
        </p>
      </div>
    </div>
  );
}
