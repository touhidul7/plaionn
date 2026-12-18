import Link from "next/link";
import { getLeagueData } from "@/lib/league";
import { getLeagueContext } from "@/lib/supabase/session";
import { AnnouncementsView } from "@/components/announcements-view";
import type { AnnouncementItem } from "@/lib/announcements-schema";

export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  const [data, context] = await Promise.all([getLeagueData(), getLeagueContext()]);
  const { supabase, leagueId, canManage } = context;

  let announcements: AnnouncementItem[] = [];
  if (leagueId === "platform") {
    // Aggregate announcements from all leagues using service client to bypass RLS
    try {
      const { createServiceClient } = await import("@/lib/supabase/admin");
      const db = createServiceClient();
      const { data: allLeagues } = await db.from("leagues").select("id").eq("sandbox",false);
      if (allLeagues && allLeagues.length > 0) {
        const results = await Promise.all(
          allLeagues.map((lg: { id: string }) =>
            db.rpc("list_active_announcements", { target_league: lg.id })
          )
        );
        announcements = results.flatMap((r) =>
          !r.error && Array.isArray(r.data) ? (r.data as AnnouncementItem[]) : []
        );
      }
    } catch {
      // fallback empty
    }
  } else {
    const { data: rows, error } = await supabase.rpc("list_active_announcements", {
      target_league: leagueId,
    });
    announcements = !error && Array.isArray(rows) ? (rows as AnnouncementItem[]) : [];
  }

  const teamsList = (data.teams || []).map((t) => ({
    entryId: t.entry_id,
    name: t.name,
  }));

  return (
    <main id="main" className="public-portal-container">
      <div className="page-heading">
        <div>
          <h1>News &amp; Announcements</h1>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Link className="button" href="/schedule">
            Schedule
          </Link>
          <Link className="button" href="/">
            Home
          </Link>
        </div>
      </div>

      <AnnouncementsView
        announcements={announcements}
        teams={teamsList}
        canManage={canManage}
      />

      <section className="panel" style={{ marginTop: "24px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "16px" }}>
        <div id="privacy">
          <h3 style={{ margin: "0 0 6px", fontSize: "15px" }}>Privacy Policy</h3>
          <p style={{ margin: 0, fontSize: "12.5px", color: "var(--muted)" }}>
            Player registration details, waivers, and billing records are restricted to authorized league staff.
          </p>
        </div>
        <div id="terms">
          <h3 style={{ margin: "0 0 6px", fontSize: "15px" }}>Terms of Use</h3>
          <p style={{ margin: 0, fontSize: "12.5px", color: "var(--muted)" }}>
            Participation is governed by {data.league.name} rules, code of conduct, and current-season waiver consent.
          </p>
        </div>
        <div id="contact">
          <h3 style={{ margin: "0 0 6px", fontSize: "15px" }}>Contact Us</h3>
          <p style={{ margin: 0, fontSize: "12.5px", color: "var(--muted)" }}>
            Reach league commissioners and officials through your team manager or account portal.
          </p>
        </div>
        <div id="sponsors">
          <h3 style={{ margin: "0 0 6px", fontSize: "15px" }}>Sponsors &amp; Partners</h3>
          <p style={{ margin: 0, fontSize: "12.5px", color: "var(--muted)" }}>
            League and team sponsorships, arena partners, and presenting sponsor placements are managed in League Dashboard.
          </p>
        </div>
      </section>
    </main>
  );
}

