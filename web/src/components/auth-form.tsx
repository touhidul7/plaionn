"use client";

import { useActionState, useState, useEffect } from "react";
import { authenticate } from "@/app/login/actions";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function AuthForm() {
  const [mode, setMode] = useState<"login" | "signup" | "forgot" | "otp">("login");
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [state, action, pending] = useActionState(authenticate, {
    error: false,
    message: "",
  });

  // Automatically forward Supabase recovery/invite links to dedicated reset-password page
  useEffect(() => {
    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      const search = window.location.search || "";
      if (
        hash.includes("type=recovery") ||
        hash.includes("access_token") ||
        search.includes("type=recovery") ||
        search.includes("code=") ||
        search.includes("mode=reset")
      ) {
        window.location.replace("/reset-password" + search + hash);
        return;
      }
      if (search.includes("expired=1") || hash.includes("otp_expired") || hash.includes("access_denied")) {
        setMode("forgot");
      }
    }

    const supabase = createSupabaseBrowserClient();
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        window.location.replace("/reset-password");
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  return (
    <form action={action} className="panel form-stack auth-panel">
      {/* Mode Switcher Tabs */}
      <div className="auth-mode-switch" style={{ marginBottom: "1rem" }}>
        {mode === "forgot" ? (
          <div style={{ textAlign: "center", width: "100%", padding: "4px 0" }}>
            <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--accent, #67e8f9)", letterSpacing: "0.04em", textTransform: "uppercase" }}>
              🔑 Account Recovery
            </span>
          </div>
        ) : (
          <>
            <button
              type="button"
              className={`auth-switch-btn ${(mode === "login" || mode === "otp") ? "active" : ""}`}
              onClick={() => setMode("login")}
              disabled={pending}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`auth-switch-btn ${mode === "signup" ? "active" : ""}`}
              onClick={() => setMode("signup")}
              disabled={pending}
            >
              Create Account
            </button>
          </>
        )}
      </div>

      {/* Sub-toggle for Sign In: Password vs Code / Magic Link */}
      {(mode === "login" || mode === "otp") && (
        <div style={{ display: "flex", gap: "8px", background: "rgba(0, 0, 0, 0.25)", padding: "4px", borderRadius: "8px", marginBottom: "0.75rem" }}>
          <button
            type="button"
            onClick={() => setMode("login")}
            style={{
              flex: 1,
              padding: "6px 10px",
              fontSize: "0.8rem",
              fontWeight: mode === "login" ? 700 : 500,
              background: mode === "login" ? "rgba(255, 255, 255, 0.12)" : "transparent",
              color: mode === "login" ? "#fff" : "var(--muted)",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            Password
          </button>
          <button
            type="button"
            onClick={() => setMode("otp")}
            style={{
              flex: 1,
              padding: "6px 10px",
              fontSize: "0.8rem",
              fontWeight: mode === "otp" ? 700 : 500,
              background: mode === "otp" ? "rgba(255, 255, 255, 0.12)" : "transparent",
              color: mode === "otp" ? "#fff" : "var(--muted)",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            Email Code / Link
          </button>
        </div>
      )}

      <div>
        <h2 style={{ margin: "0 0 6px 0", fontSize: "1.35rem" }}>
          {mode === "login"
            ? "Welcome back"
            : mode === "otp"
            ? "Sign in with Email Code"
            : mode === "signup"
            ? "Join the Hockey Network"
            : "Reset your password"}
        </h2>
        <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>
          {mode === "login"
            ? "Enter your credentials to access your league and roster."
            : mode === "otp"
            ? "We'll send a one-time sign-in link to your email."
            : mode === "signup"
            ? "Register your account for instant portal and season access."
            : "Enter your registered email and we'll send you a link to reset your password."}
        </p>
      </div>

      <input type="hidden" name="mode" value={mode} />

      {mode === "signup" && (
        <label style={{ display: "grid", gap: "6px" }}>
          <span>Full Name</span>
          <input
            type="text"
            name="fullName"
            autoComplete="name"
            required
            maxLength={100}
            placeholder="e.g. Connor McDavid"
          />
        </label>
      )}

      <label style={{ display: "grid", gap: "6px" }}>
        <span>Email Address</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={254}
          placeholder="player@example.com"
        />
      </label>

      {mode === "login" && (
        <label style={{ display: "grid", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Password</span>
            <button
              type="button"
              onClick={() => setMode("forgot")}
              style={{
                background: "none",
                border: "none",
                color: "var(--accent, #67e8f9)",
                fontSize: "12px",
                cursor: "pointer",
                padding: 0,
                textDecoration: "underline",
              }}
            >
              Forgot password?
            </button>
          </div>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            minLength={8}
            maxLength={128}
            required
            placeholder="••••••••"
          />
        </label>
      )}

      {mode === "signup" && (
        <label style={{ display: "grid", gap: "6px" }}>
          <span>Password</span>
          <input
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            placeholder="••••••••"
          />
        </label>
      )}

      <div style={{ marginTop: "0.5rem" }}>
        <button
          type="submit"
          className="button primary"
          style={{ width: "100%", padding: "12px 20px", fontSize: "1rem" }}
          disabled={pending}
        >
          {pending
            ? "Please wait…"
            : mode === "login"
            ? "Sign In to PLAIONN →"
            : mode === "otp"
            ? "Send Sign-in Code to Email →"
            : mode === "signup"
            ? "Create Free Account →"
            : "Send Password Reset Link →"}
        </button>
      </div>

      {state.message && (
        <p
          className={`form-message ${state.error ? "error" : ""}`}
          role="status"
          style={{
            padding: "8px 12px",
            borderRadius: "8px",
            background: state.error ? "rgba(239, 68, 68, 0.1)" : "rgba(199, 244, 80, 0.1)",
            border: state.error ? "1px solid rgba(239, 68, 68, 0.3)" : "1px solid rgba(199, 244, 80, 0.3)",
          }}
        >
          {state.message}
        </p>
      )}

      <div style={{ borderTop: "1px solid var(--line)", paddingTop: "1rem", marginTop: "0.5rem", textAlign: "center" }}>
        {mode === "forgot" ? (
          <button
            type="button"
            className="button button-outline"
            style={{ width: "100%" }}
            disabled={pending}
            onClick={() => setMode("login")}
          >
            ← Back to Sign In
          </button>
        ) : (
          <button
            type="button"
            className="button button-outline"
            style={{ width: "100%" }}
            disabled={pending}
            onClick={() => setMode(mode === "signup" ? "login" : "signup")}
          >
            {mode === "signup"
              ? "Already have an account? Sign in"
              : "Don't have an account yet? Register here"}
          </button>
        )}
      </div>

      <p style={{ fontSize: "0.75rem", color: "var(--muted)", margin: "0.5rem 0 0 0", textAlign: "center" }}>
        🔒 League permissions and official assignments are secured through administrator approvals.
      </p>
    </form>
  );
}
