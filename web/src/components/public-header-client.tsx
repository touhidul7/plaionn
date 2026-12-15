"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";

export interface TickerGameItem {
  id: string;
  startsAt: string;
  status: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number | null;
  awayScore?: number | null;
  arena: string;
}

interface PublicHeaderClientProps {
  leagueName: string;
  leagueId?: string;
  games: TickerGameItem[];
  user: any;
  canManage: boolean;
}

export function PublicHeaderClient({
  leagueName,
  leagueId,
  games,
  user,
  canManage,
}: PublicHeaderClientProps) {
  const pathname = usePathname();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [myTeam, setMyTeam] = useState<{ entryId: string; teamName: string } | null>(null);

  useEffect(() => {
    const syncMyTeam = () => {
      try {
        const raw = localStorage.getItem("plaionn_my_teams");
        const list = raw ? JSON.parse(raw) : [];
        setMyTeam(Array.isArray(list) && list[0] ? list[0] : null);
      } catch {
        setMyTeam(null);
      }
    };
    syncMyTeam();
    window.addEventListener("plaionn-my-team-changed", syncMyTeam);
    window.addEventListener("storage", syncMyTeam);
    return () => {
      window.removeEventListener("plaionn-my-team-changed", syncMyTeam);
      window.removeEventListener("storage", syncMyTeam);
    };
  }, []);

  // If on admin or commissioner management back-office route, completely omit public website header
  if (pathname.startsWith("/admin") || pathname.startsWith("/league")) {
    return null;
  }

  const leagueInitial = (leagueName || "P").trim().charAt(0).toUpperCase();

  const scrollTicker = (direction: "left" | "right") => {
    if (scrollRef.current) {
      const offset = direction === "left" ? -280 : 280;
      scrollRef.current.scrollBy({ left: offset, behavior: "smooth" });
    }
  };

  const navLinks = [
    { href: "/", label: "Home" },
    { href: "/schedule", label: "Schedule & Results" },
    { href: "/standings", label: "Standings" },
    { href: "/leaders", label: "Player Stats" },
    { href: "/teams", label: "Teams" },
    { href: "/playoffs", label: "Playoffs" },
    { href: "/announcements", label: "League Info" },
    { href: "/registration", label: "Register", isCta: true },
  ];

  const isScheduleView = pathname === "/schedule";

  if (leagueName === "PLAIONN Sports Platform" || pathname === "/plaionn" || leagueId === "platform") {
    return (
      <>
        <header className="plaionn-header-wrap" style={{ borderBottom: "1px solid var(--line)" }}>
          <div className="plaionn-header-top" style={{ padding: "16px 0", background: "#081017" }}>
            <div
              className="plaionn-header-top-inner"
              style={{
                maxWidth: "1200px",
                margin: "0 auto",
                padding: "0 24px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Link href="/" className="plaionn-brand-wedge" title="PLAIONN Sports Platform">
                <div
                  className="plaionn-brand-logo"
                  aria-hidden="true"
                  style={{ background: "var(--lime)", color: "#000", fontWeight: 900 }}
                >
                  P
                </div>
                <div className="plaionn-brand-text">
                  <span className="plaionn-brand-name" style={{ color: "var(--text)", letterSpacing: "0.5px" }}>
                    PLAIONN <span style={{ color: "var(--lime)" }}>SPORTS</span>
                  </span>
                  <span className="plaionn-brand-sub" style={{ color: "var(--muted)" }}>
                    Multi-Tenant Sports League Management
                  </span>
                </div>
              </Link>

              <div>
                {user ? (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Link
                      href="/admin"
                      className="button primary"
                      style={{ fontWeight: 800, fontSize: "13.5px", padding: "8px 20px", borderRadius: "8px" }}
                    >
                      Admin Console ↗
                    </Link>
                    <form action="/auth/signout" method="post" style={{ margin: 0 }}>
                      <button
                        type="submit"
                        className="button button-outline"
                        style={{ fontWeight: 600, fontSize: "13px", padding: "7px 14px", borderRadius: "8px", cursor: "pointer" }}
                      >
                        Sign Out
                      </button>
                    </form>
                  </div>
                ) : (
                  <Link
                    href="/login"
                    className="button button-outline"
                    style={{
                      fontWeight: 700,
                      fontSize: "13px",
                      padding: "7px 20px",
                      borderRadius: "8px",
                    }}
                  >
                    Login
                  </Link>
                )}
              </div>
            </div>
          </div>
        </header>
      </>
    );
  }

  if (pathname?.startsWith("/admin")) {
    const activeLeagueParam = (pathname?.startsWith("/admin/league/") ? pathname.split("/admin/league/")[1]?.split("/")[0] : null)
      || (leagueId && leagueId !== "platform" ? leagueId : null);
    const publicLeagueUrl = activeLeagueParam
      ? `/api/switch-league?league=${activeLeagueParam}&redirect=/`
      : "/";

    return (
      <header className="plaionn-header-wrap" style={{ borderBottom: "1px solid var(--line)" }}>
        <div className="plaionn-header-top" style={{ padding: "14px 0", background: "#081017" }}>
          <div className="plaionn-header-top-inner" style={{ maxWidth: "1260px", margin: "0 auto", padding: "0 24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Link href="/admin" className="plaionn-brand-wedge" title="Central Administration">
              <div className="plaionn-brand-logo" aria-hidden="true" style={{ background: "var(--lime)", color: "#000", fontWeight: 900 }}>
                ⚙
              </div>
              <div className="plaionn-brand-text">
                <span className="plaionn-brand-name" style={{ color: "var(--text)" }}>PLAIONN Multi-League Admin</span>
                <span className="plaionn-brand-sub" style={{ color: "var(--lime)", fontWeight: 700 }}>Central Management Console</span>
              </div>
            </Link>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Link href={publicLeagueUrl} className="button button-sm button-outline" style={{ fontSize: "12px", padding: "6px 14px" }}>
                Public League Website ↗
              </Link>
              <Link href="/account" className="button button-sm button-outline" style={{ fontSize: "12px", padding: "6px 14px" }}>
                Account
              </Link>
            </div>
          </div>
        </div>
      </header>
    );
  }

  return (
    <>
      <header className="plaionn-header-wrap">
      {/* 1. TOP TICKER ROW (Centered, Framed, No Empty Void) */}
      <div className="plaionn-header-top">
        <div className="plaionn-header-top-inner">
          {/* League Brand Crest */}
          <Link href="/" className="plaionn-brand-wedge" title={`Visit ${leagueName} Home`}>
            <div className="plaionn-brand-logo" aria-hidden="true">
              {leagueInitial}
            </div>
            <div className="plaionn-brand-text">
              <span className="plaionn-brand-name">{leagueName}</span>
            </div>
          </Link>

          {/* Right Game Center & Scores Widget */}
          <div className="plaionn-ticker-container" aria-label="Scores Ticker">
            {games.length > 1 && (
              <button
                type="button"
                className="plaionn-ticker-arrow"
                onClick={() => scrollTicker("left")}
                aria-label="Scroll scores left"
              >
                ‹
              </button>
            )}

            <div className="plaionn-ticker-scroll" ref={scrollRef}>
              {games.length === 0 ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "8px 16px",
                    background: "#0d1a22",
                    borderRadius: "8px",
                    border: "1px solid var(--line)",
                    fontSize: "12px",
                    color: "var(--muted)",
                  }}
                >
                  <span style={{ color: "var(--lime)", fontWeight: 800 }}>●</span>
                  <span>Season underway · Live scores and game tracking update here</span>
                </div>
              ) : (
                games.map((g) => {
                  const isFinal = g.status === "completed" || g.status === "final";
                  const isLive = g.status === "in_progress" || g.status === "live";
                  const awayWon = isFinal && typeof g.awayScore === "number" && typeof g.homeScore === "number" && g.awayScore > g.homeScore;
                  const homeWon = isFinal && typeof g.awayScore === "number" && typeof g.homeScore === "number" && g.homeScore > g.awayScore;

                  return (
                    <Link
                      key={g.id}
                      href={`/schedule/${g.id}/live`}
                      className="plaionn-game-card"
                      title={`${g.awayTeam} @ ${g.homeTeam}`}
                    >
                      <div className="plaionn-game-meta">
                        <span className="plaionn-game-date">{g.startsAt}</span>
                        <span
                          className={`plaionn-game-badge ${
                            isLive ? "live" : isFinal ? "final" : ""
                          }`}
                        >
                          {isLive ? "LIVE" : isFinal ? "FINAL" : g.startsAt}
                        </span>
                      </div>

                      <div className="plaionn-game-teams">
                        <div className="plaionn-game-team-row">
                          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "150px", fontWeight: awayWon ? 800 : 500 }}>
                            {g.awayTeam}
                          </span>
                          <span className="score" style={{ fontWeight: awayWon ? 900 : 600 }}>
                            {(isLive || isFinal) && typeof g.awayScore === "number" ? g.awayScore : "—"}
                          </span>
                        </div>
                        <div className="plaionn-game-team-row">
                          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "150px", fontWeight: homeWon ? 800 : 500 }}>
                            {g.homeTeam}
                          </span>
                          <span className="score" style={{ fontWeight: homeWon ? 900 : 600 }}>
                            {(isLive || isFinal) && typeof g.homeScore === "number" ? g.homeScore : "—"}
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>

            {games.length > 1 && (
              <button
                type="button"
                className="plaionn-ticker-arrow"
                onClick={() => scrollTicker("right")}
                aria-label="Scroll scores right"
              >
                ›
              </button>
            )}
          </div>
        </div>
      </div>
    </header>

    {/* 2. HORIZONTAL NAVIGATION BAR (Sticky to Top of Viewport) */}
    <nav className="plaionn-navbar" aria-label="League Navigation">
        <div className="plaionn-navbar-inner">
          <button
            type="button"
            className="plaionn-mobile-menu-btn"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle Navigation Menu"
          >
            {mobileOpen ? "✕" : "☰"}
          </button>

          <ul className={`plaionn-nav-menu ${mobileOpen ? "open" : ""}`}>
            {navLinks.map((link) => {
              const isHome = link.href === "/";
              const isSchedule = link.href === "/schedule";
              const isActive = isHome
                ? pathname === "/"
                : isSchedule
                  ? isScheduleView
                  : pathname.startsWith(link.href.split("?")[0]);

              return (
                <li key={link.href} className="plaionn-nav-item">
                  <Link
                    href={link.href}
                    className={`${isActive ? "active" : ""} ${link.isCta ? "button button-sm primary" : ""}`.trim()}
                    style={link.isCta ? { color: "#081017", fontWeight: 800, borderRadius: "8px", padding: "6px 14px" } : undefined}
                    onClick={() => setMobileOpen(false)}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Right side actions */}
          <div className="plaionn-nav-right" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {myTeam && (
              <Link
                href={`/teams/${myTeam.entryId}`}
                className="button button-sm button-outline"
                style={{ fontSize: "12px", padding: "6px 12px", borderColor: "var(--lime)", color: "var(--lime)" }}
                title={`Go to ${myTeam.teamName}`}
              >
                ★ {myTeam.teamName}
              </Link>
            )}
            {user ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Link
                  href="/account"
                  className="button button-sm button-outline"
                  style={{ fontSize: "12px", padding: "6px 14px" }}
                >
                  My Account
                </Link>
              </div>
            ) : (
              <Link
                href="/login"
                className="button button-sm button-outline"
                style={{ fontSize: "12px", padding: "6px 14px" }}
              >
                Player Login
              </Link>
            )}
          </div>
        </div>
      </nav>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        <Link href="/" className={pathname === "/" ? "active" : ""}>
          <span>🏠</span>
          <span>Home</span>
        </Link>
        <Link href="/schedule" className={pathname.startsWith("/schedule") ? "active" : ""}>
          <span>📅</span>
          <span>Schedule</span>
        </Link>
        <Link href="/standings" className={pathname.startsWith("/standings") ? "active" : ""}>
          <span>🏆</span>
          <span>Standings</span>
        </Link>
        <Link href="/leaders" className={pathname.startsWith("/leaders") ? "active" : ""}>
          <span>📊</span>
          <span>Stats</span>
        </Link>
        <Link href="/announcements" className={pathname.startsWith("/announcements") ? "active" : ""}>
          <span>☰</span>
          <span>More</span>
        </Link>
      </nav>
    </>
  );
}
