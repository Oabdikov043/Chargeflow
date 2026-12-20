
import React, { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../context/AuthContext";
import "./Login.css";

export default function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();

  const [form, setForm] = useState({
    fullName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const [errors, setErrors] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  function handleChange(e) {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));

    setErrors((prev) => ({
      ...prev,
      [name]: "",
    }));

    setMessage("");
  }

  async function handleSubmit(e) {
    e.preventDefault();

    const newErrors = {};
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (form.fullName.trim().length < 2) {
      newErrors.fullName = "Please enter your full name.";
    }

    if (!emailPattern.test(form.email.trim())) {
      newErrors.email = "Please enter a valid email.";
    }

    if (form.password.length < 8) {
      newErrors.password =
        "Password must be at least 8 characters.";
    }

    if (!form.confirmPassword) {
      newErrors.confirmPassword =
        "Please confirm your password.";
    } else if (
      form.password !== form.confirmPassword
    ) {
      newErrors.confirmPassword =
        "Passwords do not match.";
    }

    setErrors(newErrors);
    setMessage("");

    if (Object.keys(newErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      await register(
        form.fullName.trim(),
        form.email.trim(),
        form.password
      );

      navigate("/dashboard", { replace: true });
    } catch (error) {
      setMessage(
        error.message || "Registration failed."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <Link to="/" className="login-logo">
        <span className="login-logo-icon">⚡</span>
        ChargeFlow
      </Link>

      <div className="login-card">
        <h1>Create Account</h1>
        <p>Join the ChargeFlow platform</p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label htmlFor="fullName">Full Name</label>

            <input
              type="text"
              id="fullName"
              name="fullName"
              placeholder="Enter your full name"
              autoComplete="name"
              value={form.fullName}
              onChange={handleChange}
            />

            {errors.fullName && (
              <span className="login-error">
                {errors.fullName}
              </span>
            )}
          </div>

          <div className="login-field">
            <label htmlFor="registerEmail">
              Email Address
            </label>

            <input
              type="email"
              id="registerEmail"
              name="email"
              placeholder="example@email.com"
              autoComplete="email"
              value={form.email}
              onChange={handleChange}
            />

            {errors.email && (
              <span className="login-error">
                {errors.email}
              </span>
            )}
          </div>

          <div className="login-field">
            <label htmlFor="registerPassword">
              Password
            </label>

            <div className="login-password-wrapper">
              <input
                type={showPassword ? "text" : "password"}
                id="registerPassword"
                name="password"
                placeholder="At least 8 characters"
                autoComplete="new-password"
                value={form.password}
                onChange={handleChange}
              />

              <button
                type="button"
                className="login-toggle-password"
                onClick={() =>
                  setShowPassword(!showPassword)
                }
                aria-label={
                  showPassword
                    ? "Hide password"
                    : "Show password"
                }
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>

            {errors.password && (
              <span className="login-error">
                {errors.password}
              </span>
            )}
          </div>

          <div className="login-field">
            <label htmlFor="confirmPassword">
              Confirm Password
            </label>

            <input
              type="password"
              id="confirmPassword"
              name="confirmPassword"
              placeholder="Repeat your password"
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={handleChange}
            />

            {errors.confirmPassword && (
              <span className="login-error">
                {errors.confirmPassword}
              </span>
            )}
          </div>

          {message && (
            <p className="login-info" role="alert">
              {message}
            </p>
          )}

          <button
            type="submit"
            className="login-submit"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? "Creating Account..."
              : "Create Account"}
          </button>
        </form>

        <div className="login-footer">
          <p>
            Already have an account?{" "}
            <Link to="/login" className="auth-link">
              Sign in
            </Link>
          </p>

          <span>ChargeFlow Management System</span>
        </div>
      </div>
    </div>
  );
}
