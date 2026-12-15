"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CANONICAL_ROLES,
  ROLE_COLORS,
  ROLE_DESCRIPTIONS,
  formatGrantScope,
  type CanonicalRole,
  type UserRoleGrant,
} from "@/lib/admin-permissions";

interface DirectoryUser {
  id: string;
  name: string;
  email: string;
  grants: UserRoleGrant[];
  rolesSummary: CanonicalRole[];
  accessSummary: string[];
  accountStatus: "Invited" | "Active" | "Deactivated";
  inviteExpired: boolean;
  inviteRevoked: boolean;
  lastSignInAt: string | null;
  invitedAt: string | null;
}

interface LeagueOption {
  id: string;
  name: string;
}

interface AccessHistoryEntry {
  id: string;
  actorEmail: string;
  targetEmail: string;
  action: string;
  previousGrant: string;
  newGrant: string;
  reason: string;
  createdAt: string;
}

function emptyGrant(leagues: LeagueOption[]): UserRoleGrant {
  return {
    role: "League Admin",
    organization: "",
    leagueId: leagues[0]?.id || "",
    leagueName: leagues[0]?.name || "",
    teamEntryId: "",
    teamName: "",
    gameId: "",
    gameLabel: "",
    expiresAt: "",
  };
}

export function AdminUsersManager({
  leaguesList: initialLeaguesList = [],
}: {
  leaguesList?: string[];
}) {
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [leagues, setLeagues] = useState<LeagueOption[]>(
    initialLeaguesList.map((name, i) => ({ id: String(i), name })),
  );
  const [accessHistory, setAccessHistory] = useState<AccessHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [filterRole, setFilterRole] = useState<string>("All");
  const [filterLeague, setFilterLeague] = useState<string>("All");
  const [filterStatus, setFilterStatus] = useState<string>("All");

  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null);

  // Invite modal state
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteGrants, setInviteGrants] = useState<UserRoleGrant[]>([]);
  const [inviteReason, setInviteReason] = useState("");

  // Edit access modal state
  const [editingUser, setEditingUser] = useState<DirectoryUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editGrants, setEditGrants] = useState<UserRoleGrant[]>([]);
  const [editReason, setEditReason] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setErrorMsg(null);
    setTimeout(() => setToast(null), 5000);
  };

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users");
      const data = await res.json();
      if (res.ok && data.success) {
        setUsers(data.users || []);
        if (Array.isArray(data.leagues) && data.leagues.length > 0) {
          setLeagues(data.leagues);
        }
        setAccessHistory(data.accessHistory || []);
      } else {
        setErrorMsg(data.message || "Could not load users and access.");
      }
    } catch {
      setErrorMsg("Network error loading Users & Access.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return users.filter((u) => {
      const matchesSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.accessSummary.some((s) => s.toLowerCase().includes(q));
      const matchesRole =
        filterRole === "All" || u.grants.some((g) => g.role === filterRole);
      const matchesLeague =
        filterLeague === "All" ||
        u.grants.some(
          (g) => g.leagueId === filterLeague || g.leagueName === filterLeague,
        );
      const matchesStatus =
        filterStatus === "All" || u.accountStatus === filterStatus;
      return matchesSearch && matchesRole && matchesLeague && matchesStatus;
    });
  }, [users, searchTerm, filterRole, filterLeague, filterStatus]);

  const openInviteModal = () => {
    setInviteName("");
    setInviteEmail("");
    setInviteGrants([emptyGrant(leagues)]);
    setInviteReason("");
    setErrorMsg(null);
    setIsInviteOpen(true);
  };

  const openEditModal = (u: DirectoryUser) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditGrants(
      u.grants.length > 0 ? u.grants.map((g) => ({ ...g })) : [emptyGrant(leagues)],
    );
    setEditReason("");
    setErrorMsg(null);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: inviteName.trim(),
          email: inviteEmail.trim(),
          grants: inviteGrants,
          reason: inviteReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Could not send invitation.");
      } else {
        setIsInviteOpen(false);
        showToast(data.message || "Invitation sent.");
        await loadDirectory();
      }
    } catch {
      setErrorMsg("Network error sending invitation.");
    } finally {
      setBusy(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingUser.id,
          action: "edit_access",
          name: editName.trim(),
          grants: editGrants,
          reason: editReason.trim() || "Access updated by administrator",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Could not update access.");
      } else {
        setEditingUser(null);
        showToast(data.message || "Access updated.");
        await loadDirectory();
      }
    } catch {
      setErrorMsg("Network error updating access.");
    } finally {
      setBusy(false);
    }
  };

  const runRowAction = async (
    user: DirectoryUser,
    action:
      | "resend_invite"
      | "revoke_invite"
      | "remove_from_league"
      | "deactivate_account"
      | "reactivate_account",
    extra?: { leagueId?: string; reason?: string },
  ) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: user.id,
          action,
          ...extra,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Action failed.");
      } else {
        showToast(data.message || "Updated.");
        await loadDirectory();
      }
    } catch {
      setErrorMsg("Network error running action.");
    } finally {
      setBusy(false);
    }
  };

  const renderGrantEditor = (
    grants: UserRoleGrant[],
    setGrants: React.Dispatch<React.SetStateAction<UserRoleGrant[]>>,
  ) => (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {grants.map((g, idx) => {
        const needsOrg = g.role === "Organization Admin";
        const needsLeague = ["Commissioner", "League Admin", "Finance Manager", "Referee", "Timekeeper"].includes(g.role);
        const needsTeam = g.role === "Team Manager";
        const needsGame = ["Referee", "Timekeeper"].includes(g.role);

        return (
          <div
            key={idx}
            style={{
              background: "#081017",
              border: "1px solid #1e3347",
              borderRadius: "8px",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <select
                value={g.role}
                onChange={(e) => {
                  const role = e.target.value as CanonicalRole;
                  setGrants((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, role } : item)),
                  );
                }}
                style={{
                  flex: 1,
                  minWidth: "180px",
                  background: "#13232e",
                  border: "1px solid var(--line)",
                  borderRadius: "6px",
                  padding: "7px 10px",
                  color: "var(--text)",
                  fontSize: "13px",
                }}
              >
                {CANONICAL_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setGrants((prev) => prev.filter((_, i) => i !== idx))}
                className="button button-sm"
                style={{
                  fontSize: "11px",
                  padding: "5px 10px",
                  background: "rgba(239, 68, 68, 0.14)",
                  color: "#f87171",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                }}
              >
                Remove access
              </button>
            </div>

            <div style={{ fontSize: "11px", color: "var(--muted)" }}>
              {ROLE_DESCRIPTIONS[g.role]}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {needsOrg && (
                <input
                  type="text"
                  placeholder="Organization name (required)"
                  value={g.organization || ""}
                  onChange={(e) =>
                    setGrants((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, organization: e.target.value } : item,
                      ),
                    )
                  }
                  style={{
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "6px 10px",
                    color: "var(--text)",
                    fontSize: "12.5px",
                  }}
                />
              )}

              {needsLeague && (
                <select
                  value={g.leagueId || ""}
                  onChange={(e) => {
                    const selected = leagues.find((l) => l.id === e.target.value);
                    setGrants((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? {
                              ...item,
                              leagueId: selected?.id || "",
                              leagueName: selected?.name || "",
                            }
                          : item,
                      ),
                    );
                  }}
                  style={{
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "6px 10px",
                    color: "var(--text)",
                    fontSize: "12.5px",
                  }}
                >
                  <option value="">Select league…</option>
                  {leagues.map((lg) => (
                    <option key={lg.id} value={lg.id}>
                      {lg.name}
                    </option>
                  ))}
                </select>
              )}

              {needsTeam && (
                <input
                  type="text"
                  placeholder="Team name or entry ID (required)"
                  value={g.teamName || ""}
                  onChange={(e) =>
                    setGrants((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, teamName: e.target.value, teamEntryId: e.target.value }
                          : item,
                      ),
                    )
                  }
                  style={{
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "6px 10px",
                    color: "var(--text)",
                    fontSize: "12.5px",
                  }}
                />
              )}

              {needsGame && (
                <input
                  type="text"
                  placeholder="Assigned game ID / label"
                  value={g.gameLabel || g.gameId || ""}
                  onChange={(e) =>
                    setGrants((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, gameId: e.target.value, gameLabel: e.target.value }
                          : item,
                      ),
                    )
                  }
                  style={{
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "6px 10px",
                    color: "var(--text)",
                    fontSize: "12.5px",
                  }}
                />
              )}

              <input
                type="date"
                title="Optional expiry date"
                value={g.expiresAt ? g.expiresAt.slice(0, 10) : ""}
                onChange={(e) =>
                  setGrants((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, expiresAt: e.target.value || null } : item,
                    ),
                  )
                }
                style={{
                  background: "#13232e",
                  border: "1px solid var(--line)",
                  borderRadius: "6px",
                  padding: "6px 10px",
                  color: "var(--text)",
                  fontSize: "12.5px",
                }}
              />
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => setGrants((prev) => [...prev, emptyGrant(leagues)])}
        className="button button-sm button-outline"
        style={{ alignSelf: "flex-start", fontSize: "12px" }}
      >
        + Add role assignment
      </button>
    </div>
  );

  return (
    <section
      className="panel"
      style={{
        padding: "24px",
        background: "#0d1b24",
        border: "1px solid var(--line)",
        borderRadius: "12px",
        marginTop: "24px",
      }}
    >
      {toast && (
        <div
          style={{
            marginBottom: "14px",
            padding: "10px 14px",
            borderRadius: "8px",
            background: "rgba(199, 244, 80, 0.14)",
            border: "1px solid var(--lime)",
            color: "var(--lime)",
            fontSize: "13px",
            fontWeight: 600,
          }}
        >
          ✓ {toast}
        </div>
      )}
      {errorMsg && (
        <div
          style={{
            marginBottom: "14px",
            padding: "10px 14px",
            borderRadius: "8px",
            background: "rgba(239, 68, 68, 0.14)",
            border: "1px solid #f87171",
            color: "#f87171",
            fontSize: "13px",
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Heading & Invite Action */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "16px",
          marginBottom: "20px",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "20px", color: "var(--text)" }}>
            Users &amp; Access
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--muted)" }}>
            Manage explicit role assignments, scoped league access, invitations, and account status.
          </p>
        </div>

        <button
          onClick={openInviteModal}
          className="button primary"
          style={{ fontSize: "13px", padding: "8px 18px", fontWeight: 700 }}
        >
          + Invite user
        </button>
      </div>

      {/* Filters & Search */}
      <div
        className="admin-filter-bar"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "18px",
        }}
      >
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", flex: "1 1 auto" }}>
          <select
            value={filterLeague}
            onChange={(e) => setFilterLeague(e.target.value)}
            style={{
              width: "auto",
              minWidth: "150px",
              background: "#13232e",
              border: "1px solid var(--line)",
              borderRadius: "6px",
              padding: "7px 12px",
              color: "var(--text)",
              fontSize: "12.5px",
            }}
          >
            <option value="All">All Leagues</option>
            {leagues.map((lg) => (
              <option key={lg.id} value={lg.id}>
                {lg.name}
              </option>
            ))}
          </select>

          <select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            style={{
              width: "auto",
              minWidth: "150px",
              background: "#13232e",
              border: "1px solid var(--line)",
              borderRadius: "6px",
              padding: "7px 12px",
              color: "var(--text)",
              fontSize: "12.5px",
            }}
          >
            <option value="All">All Roles</option>
            {CANONICAL_ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            style={{
              width: "auto",
              minWidth: "170px",
              background: "#13232e",
              border: "1px solid var(--line)",
              borderRadius: "6px",
              padding: "7px 12px",
              color: "var(--text)",
              fontSize: "12.5px",
            }}
          >
            <option value="All">All Account Statuses</option>
            <option value="Invited">Invited</option>
            <option value="Active">Active</option>
            <option value="Deactivated">Deactivated</option>
          </select>
        </div>

        <input
          type="text"
          placeholder="Search by name or email..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{
            width: "auto",
            flex: "1 1 240px",
            background: "#13232e",
            border: "1px solid var(--line)",
            borderRadius: "6px",
            padding: "7px 14px",
            color: "var(--text)",
            fontSize: "13px",
            minWidth: "220px",
          }}
        />
        {(filterLeague !== "All" || filterRole !== "All" || filterStatus !== "All" || searchTerm) && (
          <button
            type="button"
            className="button button-sm button-outline admin-filter-reset"
            onClick={() => {
              setFilterLeague("All");
              setFilterRole("All");
              setFilterStatus("All");
              setSearchTerm("");
            }}
            style={{ fontSize: "12px", padding: "7px 12px" }}
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Directory Table */}
      <div style={{ overflowX: "auto" }}>
        <table className="table" style={{ width: "100%", margin: 0 }}>
          <thead>
            <tr>
              <th>Name &amp; email</th>
              <th>Roles</th>
              <th>Access to</th>
              <th>Account status</th>
              <th>Last sign-in</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "24px", color: "var(--muted)" }}>
                  Loading Users &amp; Access…
                </td>
              </tr>
            ) : filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "24px", color: "var(--muted)" }}>
                  No matching accounts found.
                </td>
              </tr>
            ) : (
              filteredUsers.map((usr) => {
                const leagueGrant = usr.grants.find((g) => g.leagueId);
                return (
                  <tr key={usr.id}>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column" }}>
                        <strong style={{ color: "var(--text)" }}>{usr.name}</strong>
                        <span style={{ fontSize: "12px", color: "var(--muted)" }}>{usr.email}</span>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                        {usr.grants.length === 0 ? (
                          <span style={{ fontSize: "12px", color: "var(--muted)" }}>No roles</span>
                        ) : (
                          usr.grants.map((g, idx) => {
                            const c = ROLE_COLORS[g.role] || "#8b5cf6";
                            return (
                              <span
                                key={idx}
                                className="badge"
                                style={{
                                  background: `${c}22`,
                                  color: c,
                                  border: `1px solid ${c}44`,
                                  fontSize: "11px",
                                  fontWeight: 700,
                                }}
                              >
                                {g.role}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>
                    <td style={{ fontSize: "12.5px", color: "var(--text)" }}>
                      {usr.grants.length === 0 ? (
                        <span style={{ color: "var(--muted)" }}>No access assigned</span>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          {usr.grants.map((g, idx) => (
                            <span key={idx}>
                              <strong>{g.role}:</strong> {formatGrantScope(g)}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                        <span
                          className="badge"
                          style={{
                            fontSize: "10px",
                            background:
                              usr.accountStatus === "Active"
                                ? "rgba(16, 185, 129, 0.2)"
                                : usr.accountStatus === "Invited"
                                  ? "rgba(245, 158, 11, 0.2)"
                                  : "rgba(239, 68, 68, 0.2)",
                            color:
                              usr.accountStatus === "Active"
                                ? "#10b981"
                                : usr.accountStatus === "Invited"
                                  ? "#f59e0b"
                                  : "#ef4444",
                          }}
                        >
                          {usr.accountStatus}
                        </span>
                        {usr.inviteExpired && (
                          <span style={{ fontSize: "10.5px", color: "#f87171" }}>
                            {usr.inviteRevoked ? "Invite revoked" : "Invite expired"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ fontSize: "12px", color: "var(--muted)" }}>
                      {usr.lastSignInAt
                        ? new Date(usr.lastSignInAt).toLocaleDateString("en-CA")
                        : "Never"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "6px", flexWrap: "nowrap", justifyContent: "flex-end", alignItems: "center", position: "relative" }}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEditModal(usr)}
                          className="button button-sm button-outline"
                          style={{ fontSize: "11.5px", padding: "5px 11px", whiteSpace: "nowrap" }}
                          title="Edit role assignments (does not affect other accounts)"
                        >
                          Edit access
                        </button>
                        <button
                          type="button"
                          aria-label={`More actions for ${usr.email}`}
                          onClick={() => setOpenMenuUserId(openMenuUserId === usr.id ? null : usr.id)}
                          className="button button-sm button-outline"
                          style={{ fontSize: "14px", padding: "4px 10px", lineHeight: 1, minWidth: "34px" }}
                        >
                          ⋮
                        </button>

                        {openMenuUserId === usr.id && (
                          <div
                            style={{
                              position: "absolute",
                              right: 0,
                              top: "calc(100% + 6px)",
                              background: "#0c1822",
                              border: "1px solid #1e3347",
                              borderRadius: "10px",
                              padding: "6px",
                              zIndex: 60,
                              minWidth: "185px",
                              boxShadow: "0 12px 30px rgba(0, 0, 0, 0.65)",
                              display: "flex",
                              flexDirection: "column",
                              gap: "4px",
                              textAlign: "left",
                            }}
                          >
                            {usr.accountStatus === "Invited" && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setOpenMenuUserId(null);
                                    runRowAction(usr, "resend_invite");
                                  }}
                                  style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "8px 10px", borderRadius: "6px", fontSize: "12px", fontWeight: 600, color: "var(--text)", cursor: "pointer" }}
                                >
                                  Resend invite
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setOpenMenuUserId(null);
                                    runRowAction(usr, "revoke_invite");
                                  }}
                                  style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "8px 10px", borderRadius: "6px", fontSize: "12px", fontWeight: 600, color: "#f59e0b", cursor: "pointer" }}
                                >
                                  Revoke invite
                                </button>
                              </>
                            )}
                            {leagueGrant?.leagueId && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  runRowAction(usr, "remove_from_league", {
                                    leagueId: leagueGrant.leagueId || "",
                                    reason: `Removed from ${leagueGrant.leagueName || "league"}`,
                                  });
                                }}
                                style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "8px 10px", borderRadius: "6px", fontSize: "12px", fontWeight: 600, color: "var(--text)", cursor: "pointer" }}
                              >
                                Remove from league
                              </button>
                            )}
                            {usr.accountStatus === "Deactivated" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  runRowAction(usr, "reactivate_account");
                                }}
                                style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "8px 10px", borderRadius: "6px", fontSize: "12px", fontWeight: 600, color: "var(--lime)", cursor: "pointer" }}
                              >
                                Reactivate account
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  runRowAction(usr, "deactivate_account");
                                }}
                                style={{ width: "100%", textAlign: "left", background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.25)", padding: "8px 10px", borderRadius: "6px", fontSize: "12px", fontWeight: 600, color: "#f87171", cursor: "pointer" }}
                              >
                                Deactivate account
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Access History */}
      {accessHistory.length > 0 && (
        <div style={{ marginTop: "24px", borderTop: "1px solid var(--line)", paddingTop: "18px" }}>
          <h3 style={{ margin: "0 0 10px", fontSize: "15px", color: "var(--text)" }}>
            Access History
          </h3>
          <div style={{ overflowX: "auto", maxHeight: "220px", overflowY: "auto" }}>
            <table className="table" style={{ width: "100%", margin: 0, fontSize: "12px" }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Actor</th>
                  <th>Account</th>
                  <th>Previous grant</th>
                  <th>New grant</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {accessHistory.slice(0, 25).map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(h.createdAt).toLocaleString("en-CA")}</td>
                    <td>{h.actorEmail}</td>
                    <td>{h.targetEmail}</td>
                    <td style={{ color: "var(--muted)" }}>{h.previousGrant}</td>
                    <td>{h.newGrant}</td>
                    <td>{h.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* INVITE USER MODAL */}
      {isInviteOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px",
          }}
        >
          <div
            style={{
              background: "#0d1b24",
              border: "1px solid var(--line)",
              borderRadius: "14px",
              padding: "24px",
              width: "100%",
              maxWidth: "600px",
              maxHeight: "90vh",
              overflowY: "auto",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ margin: 0, fontSize: "18px", color: "var(--text)" }}>Invite user</h3>
              <button
                type="button"
                onClick={() => setIsInviteOpen(false)}
                style={{ background: "none", border: "none", color: "var(--muted)", fontSize: "20px", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>
            <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 14px" }}>
              If an account already exists for this email, the new access grants will be added to that existing account.
            </p>
            <form onSubmit={handleInviteSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <label>
                  <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>Full Name</span>
                  <input
                    required
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    style={{
                      width: "100%",
                      background: "#13232e",
                      border: "1px solid var(--line)",
                      borderRadius: "6px",
                      padding: "8px 12px",
                      color: "var(--text)",
                      fontSize: "13px",
                    }}
                  />
                </label>
                <label>
                  <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>Email</span>
                  <input
                    required
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    style={{
                      width: "100%",
                      background: "#13232e",
                      border: "1px solid var(--line)",
                      borderRadius: "6px",
                      padding: "8px 12px",
                      color: "var(--text)",
                      fontSize: "13px",
                    }}
                  />
                </label>
              </div>

              <div>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                  Role Assignments
                </span>
                {renderGrantEditor(inviteGrants, setInviteGrants)}
              </div>

              <label>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>Reason (for Access History)</span>
                <input
                  type="text"
                  placeholder="e.g. Assigned league commissioner for 2026 season"
                  value={inviteReason}
                  onChange={(e) => setInviteReason(e.target.value)}
                  style={{
                    width: "100%",
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "8px 12px",
                    color: "var(--text)",
                    fontSize: "13px",
                  }}
                />
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
                <button type="button" onClick={() => setIsInviteOpen(false)} className="button" style={{ fontSize: "13px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="button primary" style={{ fontSize: "13px", fontWeight: 700 }}>
                  {busy ? "Sending…" : "Send Invitation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT ACCESS MODAL */}
      {editingUser && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px",
          }}
        >
          <div
            style={{
              background: "#0d1b24",
              border: "1px solid var(--line)",
              borderRadius: "14px",
              padding: "24px",
              width: "100%",
              maxWidth: "600px",
              maxHeight: "90vh",
              overflowY: "auto",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ margin: 0, fontSize: "18px", color: "var(--text)" }}>
                Edit access · {editingUser.email}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                style={{ background: "none", border: "none", color: "var(--muted)", fontSize: "20px", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleEditSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <label>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>Display Name</span>
                <input
                  required
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  style={{
                    width: "100%",
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "8px 12px",
                    color: "var(--text)",
                    fontSize: "13px",
                  }}
                />
              </label>

              <div>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                  Explicit Role Assignments
                </span>
                {renderGrantEditor(editGrants, setEditGrants)}
              </div>

              <label>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "4px" }}>Reason (for Access History)</span>
                <input
                  type="text"
                  placeholder="Why is this access changing?"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  style={{
                    width: "100%",
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "8px 12px",
                    color: "var(--text)",
                    fontSize: "13px",
                  }}
                />
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
                <button type="button" onClick={() => setEditingUser(null)} className="button" style={{ fontSize: "13px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="button primary" style={{ fontSize: "13px", fontWeight: 700 }}>
                  {busy ? "Saving…" : "Save Access"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
