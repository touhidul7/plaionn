"use client";

import { useState, useSyncExternalStore, useMemo } from "react";
import Link from "next/link";

export interface LeagueItem {
  id: string;
  name: string;
  domain: string;
  fallbackSubdomain?: string;
  subdomain?: string;
  status: string;
  operatorType?: string;
  season: string;
  teams: number;
  excludedTeamsCount?: number;
  commissioner: string;
  isCustom?: boolean;
}

function subscribeToLegacyLeagues(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

export function AdminLeaguesManager({
  initialLeagues,
  isLeagueAdminOnly,
}: {
  initialLeagues: LeagueItem[];
  isLeagueAdminOnly: boolean;
}) {
  const [leagues, setLeagues] = useState<LeagueItem[]>(initialLeagues);
  const [showModal, setShowModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [operatorFilter, setOperatorFilter] = useState("All");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState("");
  const [acronym, setAcronym] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [season, setSeason] = useState("Winter 2026");
  const [commissioner, setCommissioner] = useState("");

  const [saving, setSaving] = useState(false);
  const legacySnapshot = useSyncExternalStore(
    subscribeToLegacyLeagues,
    () => isLeagueAdminOnly ? "[]" : localStorage.getItem("plaionn_custom_leagues") || "[]",
    () => "[]",
  );
  const legacyLeagues = useMemo<LeagueItem[]>(() => {
    try { const value = JSON.parse(legacySnapshot); return Array.isArray(value) ? value : []; }
    catch { return []; }
  }, [legacySnapshot]);

  const saveLeague = async (value: Pick<LeagueItem, "name" | "domain" | "season" | "commissioner"> & { legacyId?: string }) => {
    const response = await fetch("/api/admin/leagues", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
    });
    const result = await response.json();
    if (!response.ok || !result.success || !result.league) throw new Error(result.message || "Could not save league.");
    return result.league as LeagueItem;
  };

  const importLegacyLeagues = async () => {
    if (isLeagueAdminOnly || saving) return;
    setSaving(true);
    try {
      for (const legacy of legacyLeagues) {
        const saved = await saveLeague({ ...legacy, legacyId: legacy.id });
        setLeagues(current => [...current.filter(l => l.id !== saved.id), saved]);
        // Remove each imported entry only after the server confirms persistence.
        const remaining = JSON.parse(localStorage.getItem("plaionn_custom_leagues") || "[]") as LeagueItem[];
        const next = remaining.filter(l => l.id !== legacy.id);
        localStorage.setItem("plaionn_custom_leagues", JSON.stringify(next));
        window.dispatchEvent(new Event("storage"));
      }
      showToast("Existing leagues and commissioner assignments saved to Supabase.");
    } catch (error) { showToast(error instanceof Error ? error.message : "Import failed. Please retry."); }
    finally { setSaving(false); }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleNameChange = (val: string) => {
    setName(val);
    const slug = val
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 10);
    if (!subdomain || subdomain.includes(".plaionn.")) {
      setSubdomain(slug ? `${slug}.plaionn.brittosoft.online` : "");
    }
    const acr = val
      .split(" ")
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 4);
    if (!acronym || acronym.length <= 4) {
      setAcronym(acr);
    }
  };

  const handleCreateLeague = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (isLeagueAdminOnly || saving) return;
    setSaving(true);
    try {
      const saved = await saveLeague({ name: name.trim(), domain: subdomain.trim(), season: season.trim(), commissioner: commissioner.trim().toLowerCase() });
      setLeagues(current => [saved, ...current.filter(l => l.id !== saved.id)]);
      setShowModal(false);
      showToast("League and commissioner assignment saved.");
    } catch (error) { showToast(error instanceof Error ? error.message : "Could not create league."); }
    finally { setSaving(false); }
  };

  const handleDeleteLeague = async (lg: LeagueItem) => {
    if (confirm(`Are you sure you want to permanently delete league "${lg.name}"? This will delete all its teams, seasons, and games.`)) {
      try {
        const res = await fetch(`/api/admin/leagues?id=${encodeURIComponent(lg.id)}`, {
          method: "DELETE",
        });
        const result = await res.json();
        if (!res.ok || !result.success) {
          showToast(result.message || "Could not delete league.");
          return;
        }
        setLeagues(current => current.filter(l => l.id !== lg.id));
        showToast(`League "${lg.name}" deleted successfully.`);
      } catch {
        showToast("Could not delete league. Please retry.");
      }
    }
  };

  return (
    <section id="leagues" className="panel" style={{ padding: "24px" }}>
      {!isLeagueAdminOnly && legacyLeagues.length > 0 && (
        <div role="status" className="notice">
          <p>{legacyLeagues.length} previously created league(s) are saved only in this browser. Save them to Supabase so their assigned admins can access them.</p>
          <button className="button primary" disabled={saving} onClick={importLegacyLeagues}>{saving ? "Saving..." : "Save existing leagues to Supabase"}</button>
        </div>
      )}
      {/* Toast Alert */}
      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            background: "#10b981",
            color: "#000",
            fontWeight: 800,
            padding: "12px 20px",
            borderRadius: "8px",
            boxShadow: "0 6px 20px rgba(0,0,0,0.5)",
            zIndex: 9999,
          }}
        >
          ✓ {toast}
        </div>
      )}

      {/* Header and Action */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "18px" }}>Leagues &amp; Domains</h2>
          <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--muted)" }}>
            Live totals (excluding Demo):{" "}
            <strong style={{ color: "var(--text)" }}>
              {leagues.filter((l) => l.status !== "Demo" && l.status !== "Archived").length}
            </strong>{" "}
            live leagues ·{" "}
            <strong style={{ color: "var(--text)" }}>
              {leagues
                .filter((l) => l.status !== "Demo" && l.status !== "Archived")
                .reduce((acc, l) => acc + (l.teams || 0), 0)}
            </strong>{" "}
            registered teams
          </p>
        </div>
        {!isLeagueAdminOnly && (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="button button-sm primary"
            style={{ fontWeight: 800, cursor: "pointer" }}
          >
            + Create New League
          </button>
        )}
      </div>

      {/* Search & Filters */}
      <div className="admin-filter-bar" style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px", alignItems: "center" }}>
        <input
          type="text"
          placeholder="Search leagues or domains..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{
            flex: "1 1 240px",
            width: "auto",
            minWidth: "200px",
            background: "#081017",
            border: "1px solid var(--line)",
            borderRadius: "6px",
            padding: "8px 12px",
            color: "var(--text)",
            fontSize: "12.5px",
          }}
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{
            width: "auto",
            minWidth: "150px",
            background: "#081017",
            border: "1px solid var(--line)",
            borderRadius: "6px",
            padding: "8px 12px",
            color: "var(--text)",
            fontSize: "12.5px",
          }}
        >
          <option value="All">All Statuses</option>
          <option value="Draft">Draft</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Archived">Archived</option>
          <option value="Demo">Demo</option>
        </select>
        <select
          value={operatorFilter}
          onChange={(e) => setOperatorFilter(e.target.value)}
          style={{
            width: "auto",
            minWidth: "150px",
            background: "#081017",
            border: "1px solid var(--line)",
            borderRadius: "6px",
            padding: "8px 12px",
            color: "var(--text)",
            fontSize: "12.5px",
          }}
        >
          <option value="All">All Operators</option>
          <option value="Internal">Internal</option>
          <option value="External">External</option>
        </select>
      </div>

      {/* Leagues Table */}
      <div style={{ overflowX: "auto" }}>
        <table className="table" style={{ width: "100%", margin: 0 }}>
          <thead>
            <tr>
              <th style={{ minWidth: "220px" }}>League Name</th>
              <th>Primary domain</th>
              <th>Current Season</th>
              <th>Registered teams · selected season</th>
              <th>Operator</th>
              <th>Status</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {leagues
              .filter((lg) => {
                const q = searchQuery.trim().toLowerCase();
                const matchesQ =
                  !q ||
                  lg.name.toLowerCase().includes(q) ||
                  lg.domain.toLowerCase().includes(q);
                const matchesStatus = statusFilter === "All" || lg.status === statusFilter;
                const matchesOp =
                  operatorFilter === "All" || (lg.operatorType || "Internal") === operatorFilter;
                return matchesQ && matchesStatus && matchesOp;
              })
              .map((lg) => (
              <tr key={lg.id}>
                <td style={{ fontWeight: 800 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                    <span style={{ color: "var(--text)", fontSize: "14px" }}>{lg.name}</span>
                    <span style={{ fontSize: "11px", color: "var(--muted)", fontWeight: 400 }}>
                      ID: {lg.id.slice(0, 8)} · {lg.commissioner}
                    </span>
                  </div>
                </td>
                <td>
                  <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                    <a
                      href={lg.domain ? `https://${lg.domain}` : `/api/switch-league?league=${lg.id}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }}
                    >
                      <code style={{ background: "rgba(103, 232, 249, 0.1)", border: "1px solid rgba(103, 232, 249, 0.25)", padding: "2px 7px", borderRadius: "4px", color: "#67e8f9", fontSize: "12px" }}>
                        {lg.domain || "Not configured"}
                      </code>
                      <span style={{ color: "#67e8f9", fontSize: "11px" }}>↗</span>
                    </a>
                    {lg.fallbackSubdomain && lg.fallbackSubdomain !== lg.domain && (
                      <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                        Fallback: {lg.fallbackSubdomain}
                      </span>
                    )}
                  </div>
                </td>
                <td>{lg.season}</td>
                <td>
                  <div style={{ display: "flex", flexDirection: "column" }}>
                    <span style={{ fontWeight: 700 }}>{lg.teams} teams</span>
                    {Boolean(lg.excludedTeamsCount && lg.excludedTeamsCount > 0) && (
                      <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                        +{lg.excludedTeamsCount} excluded (other seasons)
                      </span>
                    )}
                  </div>
                </td>
                <td>
                  <span className="badge" style={{ fontSize: "10.5px", background: "rgba(255,255,255,0.06)", color: "var(--text)" }}>
                    {lg.operatorType || "Internal"}
                  </span>
                </td>
                <td>
                  <span
                    className="badge"
                    style={{
                      background:
                        lg.status === "Active"
                          ? "rgba(16, 185, 129, 0.2)"
                          : lg.status === "Demo"
                            ? "rgba(168, 85, 247, 0.2)"
                            : lg.status === "Archived"
                              ? "rgba(148, 163, 184, 0.2)"
                              : "rgba(245, 158, 11, 0.2)",
                      color:
                        lg.status === "Active"
                          ? "#10b981"
                          : lg.status === "Demo"
                            ? "#c084fc"
                            : lg.status === "Archived"
                              ? "var(--muted)"
                              : "#f59e0b",
                      fontSize: "10px",
                    }}
                  >
                    {lg.status}
                  </span>
                </td>
                <td style={{ textAlign: "right" }}>
                  <div style={{ display: "inline-flex", gap: "6px", justifyContent: "flex-end", alignItems: "center", flexWrap: "nowrap", position: "relative" }}>
                    <Link
                      href={`/admin/league/${lg.id}`}
                      className="button button-sm primary"
                      style={{ fontSize: "11.5px", padding: "5px 12px", fontWeight: 700, whiteSpace: "nowrap" }}
                    >
                      Manage League
                    </Link>

                    <button
                      type="button"
                      aria-label={`More actions for ${lg.name}`}
                      onClick={() => setOpenMenuId(openMenuId === lg.id ? null : lg.id)}
                      className="button button-sm button-outline"
                      style={{ fontSize: "14px", padding: "4px 10px", lineHeight: 1, minWidth: "34px" }}
                    >
                      ⋮
                    </button>

                    {openMenuId === lg.id && (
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
                          minWidth: "175px",
                          boxShadow: "0 12px 30px rgba(0, 0, 0, 0.65)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          textAlign: "left",
                        }}
                      >
                        <a
                          href={`/api/switch-league?league=${lg.id}&redirect=/`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => setOpenMenuId(null)}
                          style={{
                            display: "block",
                            padding: "8px 10px",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "var(--text)",
                            textDecoration: "none",
                          }}
                        >
                          Public Website ↗
                        </a>
                        {!isLeagueAdminOnly && lg.status !== "Archived" && (
                          <button
                            type="button"
                            onClick={async () => {
                              setOpenMenuId(null);
                              if (!confirm(`Archive "${lg.name}"? Type OK to confirm archiving ${lg.name}.`)) return;
                              const res = await fetch("/api/admin/leagues", {
                                method: "PUT",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: lg.id, status: "Archived" }),
                              });
                              if (res.ok) {
                                setLeagues((prev) => prev.map((x) => (x.id === lg.id ? { ...x, status: "Archived" } : x)));
                                setToast(`Archived ${lg.name}.`);
                              }
                            }}
                            style={{
                              width: "100%",
                              textAlign: "left",
                              background: "transparent",
                              border: "none",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "var(--text)",
                              cursor: "pointer",
                            }}
                          >
                            Archive League
                          </button>
                        )}
                        {!isLeagueAdminOnly && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              handleDeleteLeague(lg);
                            }}
                            style={{
                              width: "100%",
                              textAlign: "left",
                              background: "rgba(239, 68, 68, 0.12)",
                              border: "1px solid rgba(239, 68, 68, 0.25)",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "#f87171",
                              cursor: "pointer",
                            }}
                          >
                            Delete permanently
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal: Create New League */}
      {showModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#0c1822",
              border: "1px solid var(--line)",
              borderRadius: "14px",
              padding: "28px",
              maxWidth: "520px",
              width: "100%",
              boxShadow: "0 20px 40px rgba(0, 0, 0, 0.6)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <h2 style={{ margin: 0, fontSize: "18px" }}>Create New League</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                style={{ background: "transparent", border: "none", color: "var(--muted)", fontSize: "20px", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateLeague} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                  League Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Toronto Metro Hockey League"
                  style={{
                    width: "100%",
                    background: "#13232e",
                    border: "1px solid var(--line)",
                    borderRadius: "6px",
                    padding: "10px 12px",
                    color: "var(--text)",
                    fontSize: "14px",
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                    Acronym / Code
                  </label>
                  <input
                    type="text"
                    value={acronym}
                    onChange={(e) => setAcronym(e.target.value)}
                    placeholder="e.g. TMHL"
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
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                    First Season
                  </label>
                  <input
                    type="text"
                    value={season}
                    onChange={(e) => setSeason(e.target.value)}
                    placeholder="e.g. Winter 2026"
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
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                  Domain / Subdomain Route
                </label>
                <input
                  type="text"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value)}
                  placeholder="e.g. tmhl.plaionn.brittosoft.online"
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
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginBottom: "6px" }}>
                  League Commissioner Email
                </label>
                <input
                  type="email"
                  required
                  value={commissioner}
                  onChange={(e) => setCommissioner(e.target.value)}
                  placeholder="e.g. commissioner@tmhl.com"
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
              </div>

              <div
                style={{
                  background: "rgba(103, 232, 249, 0.08)",
                  border: "1px solid rgba(103, 232, 249, 0.25)",
                  borderRadius: "8px",
                  padding: "10px 12px",
                  fontSize: "12px",
                  color: "var(--text)",
                  lineHeight: "1.4",
                }}
              >
                ✉️ <strong style={{ color: "var(--accent)" }}>Supabase Invite:</strong> The commissioner receives access to this league. New users receive an invitation email to set their password.
              </div>

              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "12px" }}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="button"
                  style={{ cursor: "pointer" }}
                >
                  Cancel
                </button>
                <button
                  type="submit" disabled={saving}
                  className="button primary"
                  style={{ fontWeight: 800, cursor: "pointer" }}
                >
                  Create League →
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
