"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminLeaguesManager, type LeagueItem } from "@/components/admin-leagues-manager";
import { AdminUsersManager } from "@/components/admin-users-manager";

interface CentralAdminShellProps {
  initialLeagues: LeagueItem[];
  isLeagueAdminOnly: boolean;
  showUserSettings: boolean;
  roleDefinitions: {
    role: string;
    scope: string;
    permissions: string;
    color: string;
  }[];
}

export function CentralAdminShell({
  initialLeagues,
  isLeagueAdminOnly,
  showUserSettings,
  roleDefinitions,
}: CentralAdminShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<string>(searchParams.get("tab") || "leagues");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const tabFromUrl = searchParams.get("tab");
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [searchParams]);

  const setTab = (key: string) => {
    setActiveTab(key);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", `/admin?tab=${key}`);
    }
  };

  const navTabs = [
    ...(!isLeagueAdminOnly ? [{ key: "organizations", label: "Organizations", icon: "🏢" }] : []),
    { key: "leagues", label: isLeagueAdminOnly ? "My League" : "Leagues & Domains", icon: "🏆", badge: initialLeagues.length },
    ...(showUserSettings ? [{ key: "users", label: "Users & Access", icon: "👥" }] : []),
    { key: "settings", label: "Admin Settings", icon: "⚙️" },
  ];

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#060d13",
        color: "#f0f4f8",
        width: "100%",
      }}
    >
      {/* Top Header & Horizontal Nav Bar: Sticky to top per Client Requirements */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          background: "#081017",
          boxShadow: "0 4px 20px rgba(0, 0, 0, 0.4)",
        }}
      >
        {/* 1. Top Header Row (Logo, Title, Tools & Settings) */}
        <header
          style={{
            background: "#081017",
            borderBottom: "1px solid #162634",
          }}
        >
        <div
          className="admin-header-inner"
          style={{
            maxWidth: "1360px",
            margin: "0 auto",
            padding: "14px 48px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
            flexWrap: "nowrap",
          }}
        >
        {/* Left: Brand Crest & Admin Console Title */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <div
            style={{
              width: "38px",
              height: "38px",
              borderRadius: "8px",
              background: "#c7f450",
              color: "#081017",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 900,
              fontSize: "18px",
              flexShrink: 0,
            }}
          >
            ⚙
          </div>

          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "15px", fontWeight: 800, color: "#ffffff" }}>
                PLAIONN Multi-League Admin
              </span>
              <span
                style={{
                  fontSize: "10px",
                  fontWeight: 800,
                  color: "#c7f450",
                  letterSpacing: "0.5px",
                  background: "rgba(255, 255, 255, 0.06)",
                  padding: "3px 8px",
                  borderRadius: "4px",
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                PLATFORM DASHBOARD
              </span>
            </div>
          </div>
        </div>

        {/* Right Tools: Public Site link & Settings */}
        <div className="admin-header-actions" style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
          <Link
            href="/"
            target="_blank"
            className="button button-sm button-outline"
            style={{ fontSize: "12px", padding: "7px 14px", textDecoration: "none", whiteSpace: "nowrap" }}
            title="Open Public Front-End Website"
          >
            Public Website ↗
          </Link>

          <Link
            href="/account"
            className="button button-sm button-outline"
            style={{ fontSize: "12px", padding: "7px 14px", textDecoration: "none", whiteSpace: "nowrap" }}
          >
            Account
          </Link>

          <button
            type="button"
            onClick={() => setTab("settings")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 14px",
              background: activeTab === "settings" ? "#c7f450" : "#101d27",
              color: activeTab === "settings" ? "#081017" : "#f0f4f8",
              border: "1px solid #1e3347",
              borderRadius: "8px",
              fontSize: "12.5px",
              fontWeight: 700,
              cursor: "pointer",
              transition: "all 0.15s ease",
              whiteSpace: "nowrap",
            }}
            title="Admin Platform Settings"
          >
            <span>⚙️</span>
            <span>Settings</span>
          </button>
        </div>
        </div>
      </header>

      {/* 2. Main Tab Navigation Bar: Desktop Horizontal / Mobile Hamburger Drawer */}
      <nav
        className="admin-nav-desktop"
        style={{
          background: "#091219",
          borderBottom: "1px solid #162634",
        }}
      >
        <div
          className="admin-nav-inner"
          style={{
            maxWidth: "1360px",
            margin: "0 auto",
            padding: "0 48px",
            display: "flex",
            gap: "4px",
            overflowX: "auto",
          }}
        >
        {navTabs.map((item) => {
          const isActive = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "12px 18px",
                border: "none",
                borderBottom: isActive ? "3px solid #c7f450" : "3px solid transparent",
                background: "transparent",
                color: isActive ? "#ffffff" : "#94a3b8",
                fontSize: "13px",
                fontWeight: isActive ? 800 : 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
                transition: "all 0.15s ease",
              }}
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span
                  style={{
                    fontSize: "10px",
                    padding: "1px 6px",
                    borderRadius: "10px",
                    fontWeight: 700,
                    background: isActive ? "#c7f450" : "rgba(255,255,255,0.08)",
                    color: isActive ? "#081017" : "var(--muted)",
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
        </div>
      </nav>

      {/* Mobile Hamburger Bar & Slide-Out Menu */}
      <div className="admin-mobile-bar">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open navigation menu"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            background: "#101d27",
            color: "#ffffff",
            border: "1px solid #1e3347",
            borderRadius: "8px",
            padding: "8px 12px",
            fontSize: "13px",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          <span>☰</span>
          <span>Menu</span>
        </button>
        <span style={{ fontSize: "13px", fontWeight: 700, color: "#c7f450" }}>
          {navTabs.find((t) => t.key === activeTab)?.icon}{" "}
          {navTabs.find((t) => t.key === activeTab)?.label || "Platform Dashboard"}
        </span>
      </div>

      {mobileMenuOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
          }}
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            style={{
              width: "280px",
              maxWidth: "85vw",
              height: "100%",
              background: "#081017",
              borderRight: "1px solid #162634",
              padding: "18px 14px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "14px", color: "#c7f450" }}>Platform Dashboard</strong>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                style={{ background: "none", border: "none", color: "#94a3b8", fontSize: "20px", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>
            {navTabs.map((item) => {
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 14px",
                    borderRadius: "8px",
                    border: isActive ? "1px solid #c7f450" : "1px solid transparent",
                    background: isActive ? "rgba(199, 244, 80, 0.12)" : "#0d1b24",
                    color: isActive ? "#ffffff" : "#94a3b8",
                    fontSize: "14px",
                    fontWeight: isActive ? 800 : 600,
                    cursor: "pointer",
                  }}
                >
                  <span>{item.icon} {item.label}</span>
                  {item.badge !== undefined && <span className="badge">{item.badge}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      </div>

      {/* 3. Main Content Body: Standardized Full-Width Layout */}
      <main className="admin-main-inner" style={{ padding: "24px 48px", maxWidth: "1360px", margin: "0 auto" }}>
        {/* Tab 0: Organizations Portfolio Dashboard */}
        {activeTab === "organizations" && !isLeagueAdminOnly && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div style={{ background: "#0c1822", border: "1px solid #162634", borderRadius: "12px", padding: "24px" }}>
              <h2 style={{ margin: "0 0 6px", fontSize: "18px" }}>Organizations &amp; Portfolio Overview</h2>
              <p style={{ margin: "0 0 18px", fontSize: "13px", color: "var(--muted)" }}>
                Consolidated multi-league portfolio metrics grouped by operator across the platform.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px", marginBottom: "20px" }}>
                <button
                  type="button"
                  onClick={() => setTab("leagues")}
                  style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "6px", width: "100%", textAlign: "left", cursor: "pointer", background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}
                >
                  <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600 }}>Live Leagues</span>
                  <div style={{ fontSize: "26px", fontWeight: 900, color: "#c7f450", lineHeight: 1 }}>
                    {initialLeagues.filter((l) => l.status !== "Demo" && l.status !== "Archived").length}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("leagues")}
                  style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "6px", width: "100%", textAlign: "left", cursor: "pointer", background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}
                >
                  <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600 }}>Registered Teams</span>
                  <div style={{ fontSize: "26px", fontWeight: 900, color: "#f0f4f8", lineHeight: 1 }}>
                    {initialLeagues.filter((l) => l.status !== "Demo" && l.status !== "Archived").reduce((s, l) => s + (l.teams || 0), 0)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("users")}
                  style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "6px", width: "100%", textAlign: "left", cursor: "pointer", background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}
                >
                  <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600 }}>Demo / Sandbox Leagues</span>
                  <div style={{ fontSize: "26px", fontWeight: 900, color: "#c084fc", lineHeight: 1 }}>
                    {initialLeagues.filter((l) => l.status === "Demo").length}
                  </div>
                </button>
              </div>
              <table className="table" style={{ width: "100%", margin: 0, fontSize: "12.5px" }}>
                <thead>
                  <tr>
                    <th>League</th>
                    <th>Primary Domain</th>
                    <th>Season</th>
                    <th>Teams</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {initialLeagues.map((lg) => (
                    <tr key={lg.id}>
                      <td style={{ fontWeight: 700 }}>{lg.name}</td>
                      <td><code>{lg.domain}</code></td>
                      <td>{lg.season}</td>
                      <td>{lg.teams}</td>
                      <td>{lg.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 1: Leagues & Domains */}
        {activeTab === "leagues" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <AdminLeaguesManager initialLeagues={initialLeagues} isLeagueAdminOnly={isLeagueAdminOnly} />
          </div>
        )}

        {/* Tab 2: Platform Users & Access Roles (Super Admin) */}
        {activeTab === "users" && showUserSettings && (
          <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
            <AdminUsersManager leaguesList={initialLeagues.map((l) => l.name)} />

            {/* Embedded Roles & Permissions Matrix */}
            <div className="panel" style={{ padding: "24px", background: "#0c1822", border: "1px solid #162634", borderRadius: "12px" }}>
              <div style={{ marginBottom: "18px" }}>
                <h3 style={{ margin: 0, fontSize: "16px" }}>Platform Access Control &amp; Roles Matrix</h3>
                <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--muted)" }}>
                  Central administration enforces strict role separation across the entire ecosystem.
                </p>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
                {roleDefinitions.map((item) => (
                  <div
                    key={item.role}
                    style={{
                      background: "#081017",
                      border: "1px solid #162634",
                      borderRadius: "10px",
                      padding: "16px 18px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong style={{ fontSize: "14px", color: item.color }}>{item.role}</strong>
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: 700,
                          padding: "2px 6px",
                          borderRadius: "4px",
                          background: "rgba(255,255,255,0.08)",
                          color: "var(--muted)",
                        }}
                      >
                        {item.scope}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: "12px", color: "var(--muted)", lineHeight: 1.4 }}>
                      {item.permissions}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Admin Settings & System Overview */}
        {activeTab === "settings" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div style={{ background: "#0c1822", border: "1px solid #162634", borderRadius: "12px", padding: "24px" }}>
              <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Platform Environment &amp; System Settings</h3>
              <p style={{ margin: "0 0 20px", fontSize: "12.5px", color: "var(--muted)" }}>
                Global SaaS configuration, multi-tenant isolation, and administrator session management.
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px", marginBottom: "24px" }}>
                <div style={{ background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}>
                  <span style={{ fontSize: "12px", color: "var(--muted)" }}>Platform Mode</span>
                  <div style={{ fontSize: "18px", fontWeight: 800, color: "#c7f450", marginTop: "4px" }}>
                    Multi-Tenant SaaS
                  </div>
                  <span style={{ fontSize: "11px", color: "var(--muted)" }}>Independent subdomains and custom domains supported</span>
                </div>

                <div style={{ background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}>
                  <span style={{ fontSize: "12px", color: "var(--muted)" }}>Registered Leagues</span>
                  <div style={{ fontSize: "18px", fontWeight: 800, color: "#38bdf8", marginTop: "4px" }}>
                    {initialLeagues.length} Active
                  </div>
                  <span style={{ fontSize: "11px", color: "var(--muted)" }}>With isolated database scoping &amp; season settings</span>
                </div>

                <div style={{ background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}>
                  <span style={{ fontSize: "12px", color: "var(--muted)" }}>Administrator Role</span>
                  <div style={{ fontSize: "18px", fontWeight: 800, color: showUserSettings ? "#ef4444" : "#10b981", marginTop: "4px" }}>
                    {showUserSettings ? "Super Admin" : "League Commissioner"}
                  </div>
                  <span style={{ fontSize: "11px", color: "var(--muted)" }}>Authorized for cross-league governance</span>
                </div>
              </div>

              <div style={{ borderTop: "1px solid #162634", paddingTop: "18px", marginTop: "18px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px" }}>
                <div style={{ background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}>
                  <h4 style={{ margin: "0 0 6px", fontSize: "14px", color: "#c7f450" }}>Administration → Recovery</h4>
                  <p style={{ margin: "0 0 10px", fontSize: "12px", color: "var(--muted)", lineHeight: 1.5 }}>
                    Staging restore verification: reconcile league ({initialLeagues.length}), user, game, and payment counts before launch and confirm historical records open cleanly.
                  </p>
                  <span className="badge" style={{ fontSize: "10.5px", background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>
                    Backup &amp; Restore Checklist Ready
                  </span>
                </div>

                <div style={{ background: "#081017", border: "1px solid #162634", borderRadius: "10px", padding: "16px" }}>
                  <h4 style={{ margin: "0 0 6px", fontSize: "14px", color: "#38bdf8" }}>Administration → AI Assistant</h4>
                  <p style={{ margin: "0 0 10px", fontSize: "12px", color: "var(--muted)", lineHeight: 1.5 }}>
                    Permission-scoped read-only queries (missing waivers, unpaid balances, available officials) and preview-confirmed drafts for scheduling, rollover, and reminders.
                  </p>
                  <span className="badge" style={{ fontSize: "10.5px", background: "rgba(56, 189, 248, 0.16)", color: "#38bdf8" }}>
                    Preview &amp; Confirmation Enforced
                  </span>
                </div>
              </div>

              <div style={{ borderTop: "1px solid #162634", paddingTop: "18px", marginTop: "18px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: "14px" }}>Session &amp; Account Control</h4>
                  <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--muted)" }}>
                    Manage your credentials or terminate current administrative session.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "10px" }}>
                  <Link href="/account" className="button button-sm button-outline" style={{ fontSize: "12px", padding: "6px 14px", textDecoration: "none" }}>
                    Manage Account
                  </Link>
                  <form action="/auth/signout" method="post" style={{ margin: 0 }}>
                    <button
                      type="submit"
                      className="button button-sm"
                      style={{ fontSize: "12px", padding: "6px 14px", background: "rgba(239, 68, 68, 0.15)", color: "#f87171", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: "6px", cursor: "pointer", fontWeight: 700 }}
                    >
                      Sign Out
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
