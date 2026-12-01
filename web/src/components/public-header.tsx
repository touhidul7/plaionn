import { getLeagueContext } from "@/lib/supabase/session";
import { PublicHeaderClient, type TickerGameItem } from "./public-header-client";
import { sanitizeVenueName } from "@/lib/sanitize";
import { getUnifiedLeagueGames } from "@/lib/league-standings";

export async function PublicHeader() {
  const { supabase, league, user, canManage } = await getLeagueContext();

  let games: TickerGameItem[] = [];

  try {
    if (league.id === "platform") throw new Error("skip");
    const { data: publicGamesData } = await supabase.rpc("get_public_schedule", {
      target_league: league.id,
    });

    if (publicGamesData && Array.isArray(publicGamesData) && publicGamesData.length > 0) {
      const slice = publicGamesData.slice(0, 10);
      const gameIds = slice.map((g: any) => g.game_id || g.id).filter(Boolean);
      let goalEvents: any[] = [];
      let voidSet = new Set<string>();
      try {
        const { createServiceClient } = await import("@/lib/supabase/admin");
        const db = createServiceClient();
        const [evRes, vRes] = await Promise.all([
          db.from("game_events").select("id, game_id, team_entry_id").in("game_id", gameIds).eq("event_kind", "goal"),
          db.from("game_event_voids").select("event_id").in("game_id", gameIds),
        ]);
        voidSet = new Set((vRes.data || []).map((v: any) => v.event_id));
        goalEvents = (evRes.data || []).filter((e: any) => !voidSet.has(e.id));
      } catch {}

      games = slice.map((g: any) => {
        const gid = g.game_id || g.id;
        let homeScore = g.home_score;
        let awayScore = g.away_score;
        if (homeScore === null || awayScore === null) {
          const gGoals = goalEvents.filter((e: any) => e.game_id === gid);
          if (gGoals.length > 0 || g.status === "completed" || g.status === "in_progress" || g.status === "live") {
            homeScore = gGoals.filter((e: any) => e.team_entry_id === g.home_entry_id).length;
            awayScore = gGoals.filter((e: any) => e.team_entry_id === g.away_entry_id).length;
          }
        }
        return {
          id: gid,
          startsAt:
            new Date(g.starts_at).toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            }) +
            " @ " +
            new Date(g.starts_at).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            }),
          status: g.status,
          homeTeam: g.home_team_name ?? "Home",
          awayTeam: g.away_team_name ?? "Away",
          homeScore,
          awayScore,
          arena: g.venue_name
            ? `${sanitizeVenueName(g.venue_name)} - ${g.rink_name ?? "Rink 1"}`
            : "Metro Arena",
        };
      });
    } else {
      // Fallback query to games table
      const { data: rawGames } = await supabase
        .from("games")
        .select("id, starts_at, status, home_entry_id, away_entry_id, rink_id")
        .eq("league_id", league.id)
        .order("starts_at", { ascending: false })
        .limit(8);

      if (rawGames && rawGames.length > 0) {
        const { data: teamEntries } = await supabase
          .from("team_entries")
          .select("id, teams(name)")
          .eq("league_id", league.id);

        const entries = (teamEntries as any[]) || [];
        const getName = (id: string) =>
          entries.find((e) => e.id === id)?.teams?.name ?? "Team";

        games = rawGames.map((g) => ({
          id: g.id,
          startsAt:
            new Date(g.starts_at).toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            }) +
            " @ " +
            new Date(g.starts_at).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            }),
          status: g.status,
          homeTeam: getName(g.home_entry_id),
          awayTeam: getName(g.away_entry_id),
          homeScore: null,
          awayScore: null,
          arena: "Rink Arena",
        }));
      }
    }
  } catch {
    // Graceful fallback
  }

  if (games.length === 0 && league.id !== "platform") {
    const unified = getUnifiedLeagueGames(league.id, league.name);
    games = unified.map((g) => ({
      id: g.game_id,
      startsAt:
        new Date(g.starts_at).toLocaleDateString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
        }) +
        " · " +
        new Date(g.starts_at).toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
        }),
      status: g.status,
      homeTeam: g.home_team_name,
      awayTeam: g.away_team_name,
      homeScore: g.home_score,
      awayScore: g.away_score,
      arena: `${sanitizeVenueName(g.venue_name)} - ${g.rink_name}`,
    }));
  }

  return (
    <PublicHeaderClient
      leagueName={league.name}
      leagueId={league.id}
      games={games}
      user={user}
      canManage={canManage}
    />
  );
}
