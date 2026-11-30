
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

const AuthContext = createContext(null);

const API_URL = import.meta.env.VITE_API_URL;

const isPreview =
  import.meta.env.DEV &&
  import.meta.env.VITE_AUTH_PREVIEW === "true";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(
    !isPreview && Boolean(API_URL)
  );

  useEffect(() => {
    if (isPreview || !API_URL) {
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();

    async function checkSession() {
      try {
        // Temporary API contract - to be agreed with Backend team.
        const response = await fetch(`${API_URL}/auth/me`, {
          credentials: "include",
          signal: controller.signal,
        });

        if (response.ok) {
          const data = await response.json();
          setUser(data.user ?? null);
        } else {
          setUser(null);
        }
      } catch (error) {
        if (error.name !== "AbortError") {
          console.error("Session check failed:", error);
          setUser(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    checkSession();

    return () => controller.abort();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        isPreview,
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
