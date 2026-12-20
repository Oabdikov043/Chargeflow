
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import { apiRequest } from "../services/api";

const AuthContext = createContext(null);

const isPreview =
  import.meta.env.DEV &&
  import.meta.env.VITE_AUTH_PREVIEW === "true";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function checkSession() {
      const token = sessionStorage.getItem("chargeflow_token");

      if (isPreview || !token) {
        if (active) setIsLoading(false);
        return;
      }

      try {
        const currentUser = await apiRequest("/auth/me");

        if (active) {
          setUser(currentUser);
        }
      } catch (error) {
        console.error("Session check failed:", error);

        sessionStorage.removeItem("chargeflow_token");

        if (active) {
          setUser(null);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    checkSession();

    return () => {
      active = false;
    };
  }, []);

  async function login(email, password) {
    const data = await apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    sessionStorage.setItem("chargeflow_token", data.token);
    setUser(data.user);

    return data.user;
  }

  async function register(name, email, password) {
    const data = await apiRequest("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });

    sessionStorage.setItem("chargeflow_token", data.token);
    setUser(data.user);

    return data.user;
  }

  function logout() {
    sessionStorage.removeItem("chargeflow_token");
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        isPreview,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
