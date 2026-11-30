
import React, { useState } from "react";
import { Link } from "react-router";
import "./Login.css";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState("");

  function handleSubmit(e) {
    e.preventDefault();

    const newErrors = {};
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!email.trim()) {
      newErrors.email = "Email is required.";
    } else if (!emailPattern.test(email.trim())) {
      newErrors.email = "Please enter a valid email.";
    }

    if (!password) {
      newErrors.password = "Password is required.";
    }

    setErrors(newErrors);
    setMessage("");

    if (Object.keys(newErrors).length > 0) {
      return;
    }

    // TODO: Connect with backend authentication API.
    setMessage("Form is valid. Authentication API is not connected yet.");
  }

  return (
    <div className="login-page">
      <Link to="/" className="login-logo">
        <span className="login-logo-icon">⚡</span>
        ChargeFlow
      </Link>

      <div className="login-card">
        <h1>Welcome back</h1>
        <p>Sign in to manage your charging network</p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label htmlFor="email">Email address</label>

            <input
              id="email"
              type="email"
              placeholder="example@email.com"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((prev) => ({ ...prev, email: "" }));
                setMessage("");
              }}
            />

            {errors.email && (
              <span className="login-error">{errors.email}</span>
            )}
          </div>

          <div className="login-field">
            <label htmlFor="password">Password</label>

            <div className="login-password-wrapper">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter your password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrors((prev) => ({ ...prev, password: "" }));
                  setMessage("");
                }}
              />

              <button
                type="button"
                className="login-toggle-password"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>

            {errors.password && (
              <span className="login-error">{errors.password}</span>
            )}
          </div>

          {message && (
            <p className="login-info" role="status">{message}</p>
          )}

          <button type="submit" className="login-submit">
            Sign In
          </button>
        </form>

        <div className="login-footer">
     <p>   Don't have an account?{" "}
       <Link to="/register" className="auth-link">Create an account</Link>
     </p>
  <span>ChargeFlow Management System</span>
</div>
      </div>
    </div>
  );
}
