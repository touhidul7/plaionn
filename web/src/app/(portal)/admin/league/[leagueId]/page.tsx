import { notFound } from "next/navigation";
import { getAdminAccess, listAdminLeagues, createServiceClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LeagueAdminShell, type LeagueAdminData } from "@/components/league-admin-shell";

export const dynamic = "force-dynamic";

export default async function LeagueBackendPage({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { leagueId } = await params;
  const { tab } = await searchParams;
  const access = await getAdminAccess();
  if (!access.user || !access.canManageLeague(leagueId)) notFound();

  const leagues = await listAdminLeagues(access);
  const league = leagues.find((l) => l.id === leagueId);
  if (!league) notFound();

  // Use service client for all admin data fetching to bypass RLS restrictions
  let supabase: ReturnType<typeof createServiceClient>;
  try {
    supabase = createServiceClient();
  } catch {
    supabase = await createSupabaseServerClient(true) as unknown as ReturnType<typeof createServiceClient>;
  }

  // Fetch seasons, divisions, teams, games, venues, rinks, staff, registrations, overrides
  const [
    seasonsRes,
    divisionsRes,
    teamsRes,
    gamesRes,
    venuesRes,
    rinksRes,
    staffRes,
    settingsRes,
    regsRes,
    rosterMembersRes,
    overridesRes,
    eventsRes, voidsRes, resultsRes, goaliesRes,
  ] = await Promise.all([
    supabase.from("seasons").select("id, name").eq("league_id", leagueId).order("name"),
    supabase.from("divisions").select("id, name, season_id, seasons(name)").eq("league_id", leagueId),
    supabase.from("team_entries").select("id, team_id, division_id, teams(id, name), divisions(id, name, seasons(name))").eq("league_id", leagueId),
    supabase.from("games").select("id, starts_at, status, home_entry_id, away_entry_id, rink_id, competition_stage, started_at").eq("league_id", leagueId).order("starts_at", { ascending: false }).limit(40),
    supabase.from("venues").select("id, name, time_zone, address").eq("league_id", leagueId),
    supabase.from("rinks").select("id, name, venue_id").eq("league_id", leagueId),
    access.supabase.rpc("get_league_staff_members", { target_league: leagueId }),
    supabase.from("season_settings").select("*").eq("league_id", leagueId),
    supabase.from("player_registrations").select("id, status, position, user_id, player_id, created_at, season_id").eq("league_id", leagueId),
    supabase.from("roster_memberships").select("id, player_id, team_entry_id, jersey_number, position, status").eq("league_id", leagueId),
    supabase.from("player_eligibility_overrides").select("id, reason, granted_at").eq("league_id", leagueId).is("revoked_at", null),
    supabase.from("game_events").select("id, game_id, team_entry_id, event_kind, period, player_id, assist_one_id, assist_two_id, clock_seconds_remaining, recorded_at").eq("league_id", leagueId).order("recorded_at", { ascending: true }),
    supabase.from("game_event_voids").select("event_id").eq("league_id",leagueId),
    supabase.from("game_results").select("game_id,status,submitted_by,home_score,away_score,shootout_home,shootout_away").eq("league_id",leagueId),
    supabase.from("game_goalie_stints").select("game_id,team_entry_id,shots_against,goals_against").eq("league_id",leagueId),
  ]);

  const seasons = seasonsRes.data || [];
  const divisions = (divisionsRes.data || []).map((d: any) => ({
    id: d.id,
    name: d.name,
    season_id: d.season_id,
    season_name: d.seasons?.name || "Regular Season",
  }));

  const teams = (teamsRes.data || []).map((t: any) => ({
    id: t.teams?.id || t.id,
    entry_id: t.id,
    division_id: t.division_id,
    name: t.teams?.name || "Team",
    division_name: t.divisions?.name || "Division",
    season_name: t.divisions?.seasons?.name || "Winter 2026",
  }));

  const teamNameMap = new Map(teams.map((t) => [t.entry_id, t.name]));
  const rinkNameMap = new Map((rinksRes.data || []).map((r) => [r.id, r.name]));

  const voidIds = new Set(voidsRes.data?.map(v=>v.event_id));
  const rawEvents = (eventsRes.data || []).filter(e=>!voidIds.has(e.id));
  const games = (gamesRes.data || []).map((g: any) => {
    const result = resultsRes.data?.find(r=>r.game_id===g.id);
    const divisionId = teams.find(t=>t.entry_id===g.home_entry_id)?.division_id;
    const seasonId = divisions.find(d=>d.id===divisionId)?.season_id;
    const format = settingsRes.data?.find(s=>s.season_id===seasonId);
    const saves = (entry:string) => (goaliesRes.data || [])
      .filter(r=>r.game_id===g.id && r.team_entry_id===entry)
      .reduce((sum,r)=>sum+r.shots_against-r.goals_against,0);
    const gameGoals = rawEvents.filter((e: any) => e.game_id === g.id && e.event_kind === "goal");
    const homeScore = gameGoals.filter((e: any) => e.team_entry_id === g.home_entry_id).length;
    const awayScore = gameGoals.filter((e: any) => e.team_entry_id === g.away_entry_id).length;
    return {
      id: g.id,
      starts_at: g.starts_at,
      stage:g.competition_stage,
      zone:venuesRes.data?.find(v=>v.id===rinksRes.data?.find(r=>r.id===g.rink_id)?.venue_id)?.time_zone,
      status: result?.status==="approved" ? "final" : result?.status==="pending" ? "pending"
        : g.status==="scheduled" && (g.started_at || result?.status==="correction") ? "in_progress" : g.status,
      shootout: result?.shootout_home && result.status!=="correction" ? {
        home:result.shootout_home.split("1").length-1, away:result.shootout_away.split("1").length-1,
      } : null,
      correction: result?.status==="correction",
      canReview: result?.status==="pending" && result.submitted_by!==access.user?.id,
      periodCount: format?.period_count ?? 3,
      periodMinutes: format?.period_minutes ?? 20,
      homeSaves: saves(g.home_entry_id),
      awaySaves: saves(g.away_entry_id),
      home_entry_id: g.home_entry_id,
      away_entry_id: g.away_entry_id,
      home_name: teamNameMap.get(g.home_entry_id) || "Home Team",
      away_name: teamNameMap.get(g.away_entry_id) || "Away Team",
      home_score: result && result.status!=="correction" ? result.home_score : homeScore,
      away_score: result && result.status!=="correction" ? result.away_score : awayScore,
      rink_name: rinkNameMap.get(g.rink_id) || "Rink 1",
    };
  });

  const staff = (!staffRes.error && Array.isArray(staffRes.data)) ? staffRes.data : [];
  const settings = settingsRes.data?.[0] || null;

  // Resolve player profiles for registrations and rosters
  const rawRegs = regsRes.data || [];
  const rawRoster = rosterMembersRes.data || [];
  const allPlayerIds = Array.from(
    new Set([
      ...rawRegs.map((r: any) => r.player_id),
      ...rawRoster.map((r: any) => r.player_id),
    ])
  ).filter(Boolean);

  const { data: resolvedPlayers } = allPlayerIds.length > 0
    ? await supabase.from("players").select("id, display_name").in("id", allPlayerIds)
    : { data: [] };
  const playerNameMap = new Map((resolvedPlayers || []).map((p: any) => [p.id, p.display_name]));

  const registrations = rawRegs.map((r: any) => ({
    id: r.id,
    seasonId:r.season_id,
    playerName: playerNameMap.get(r.player_id) || "Registered Player",
    position: r.position,
    status: r.status,
    createdAt: new Date(r.created_at).toLocaleDateString(),
  }));

  const [billingConfigsRes, playerMetaRes, themeRes] = await Promise.all([
    supabase
      .from("league_announcements")
      .select("team_entry_id, message")
      .eq("league_id", leagueId)
      .eq("title", "__TEAM_BILLING_CONFIG__"),
    supabase
      .from("league_announcements")
      .select("message")
      .eq("league_id", leagueId)
      .eq("title", "__PLAYER_BILLING_META__"),
    supabase
      .from("league_announcements")
      .select("message")
      .eq("league_id", leagueId)
      .eq("title", "__LEAGUE_THEME__")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);

  const teamBillingMap = new Map<string, any>();
  for (const row of billingConfigsRes.data || []) {
    try {
      const parsed = JSON.parse(row.message);
      if (row.team_entry_id) teamBillingMap.set(row.team_entry_id, parsed);
    } catch {}
  }

  const playerMetaMap = new Map<string, { email?: string | null; paidCents?: number }>();
  for (const row of playerMetaRes.data || []) {
    try {
      const parsed = JSON.parse(row.message);
      if (parsed.playerId) playerMetaMap.set(parsed.playerId, parsed);
    } catch {}
  }

  const fullAccess = access.canAdministerLeague(leagueId);
  const [{data:contacts},{data:receipts,error:paymentError},{data:inbox}] = await Promise.all([
    supabase.from("roster_contacts").select("membership_id,email").in("membership_id",rawRoster.map(r=>r.id)),
    supabase.from("league_receipts").select("*").eq("league_id",leagueId).order("recorded_at",{ascending:false}),
    supabase.from("sandbox_inbox").select("recipient,subject,created_at").eq("league_id",leagueId).order("created_at",{ascending:false}),
  ]);
  if (paymentError && fullAccess) throw new Error("Could not load payment history.");
  const paid = (entry:string,player:string|null) => (receipts||[]).reduce((total,row)=>
    row.team_entry_id===entry && row.player_id===player ? total+row.cents : total,0);
  const teamsWithBilling = teams.map((t) => {
    const cfg = teamBillingMap.get(t.entry_id);
    return {
      ...t,
      paymentMethod: (cfg?.paymentMethod as "team_manager" | "players") || "team_manager",
      teamFeeCents: Number(cfg?.teamFeeCents || 0),
      playerFeeCents: Number(cfg?.playerFeeCents || 0),
      managerEmail: cfg?.managerEmail || "",
      paidCents: Number(cfg?.paidCents || 0) + paid(t.entry_id,null),
      ghlInvoiceId: cfg?.ghlInvoiceId || null,
    };
  });

  const rosterPlayers = rawRoster.map((r: any) => {
    const meta = playerMetaMap.get(r.player_id);
    return {
      id: r.id,
      playerId: r.player_id,
      playerName: playerNameMap.get(r.player_id) || "Roster Player",
      email: contacts?.find(c=>c.membership_id===r.id)?.email ?? meta?.email ?? "",
      teamEntryId: r.team_entry_id,
      teamName: teamNameMap.get(r.team_entry_id) || "Assigned Team",
      jerseyNumber: r.jersey_number,
      position: r.position || "F",
      status: r.status || "active",
      paidCents: Number(meta?.paidCents || 0) + paid(r.team_entry_id,r.player_id),
    };
  });

  let initialThemeColor: string | null = null;
  let initialCustomDomain: string | null = null;
  if (themeRes.data && themeRes.data[0]?.message) {
    try {
      const parsed = JSON.parse(themeRes.data[0].message);
      if (parsed.primaryColor) initialThemeColor = parsed.primaryColor;
      if (parsed.domain) initialCustomDomain = parsed.domain;
    } catch {}
  }

  const adminData: LeagueAdminData = {
    league: {
      id: league.id,
      name: league.name,
      season: league.season,
      teams: teamsWithBilling.length,
    },
    schedulerOnly: !fullAccess,
    sandbox: league.sandbox,
    primaryHost:league.domain, verified:league.verified, fallbackHost:league.fallbackSubdomain,
    platformAccess:access.isPlatformAdmin, commissioner:staff.find((r:{role:string})=>r.role==="commissioner")?.email || league.commissioner,
    inbox:inbox || [], receipts:receipts || [],
    staffError:Boolean(staffRes.error), rinkError:Boolean(rinksRes.error || venuesRes.error),
    allLeagues: leagues.map((l) => ({ id: l.id, name: l.name })),
    seasons,
    divisions,
    teams: teamsWithBilling,
    rosterPlayers,
    games,
    gameEvents: rawEvents,
    venues: venuesRes.data || [],
    rinks: rinksRes.data || [],
    staff,
    registrations,
    rosterCount: rosterPlayers.length,
    overridesCount: (overridesRes.data || []).length,
    settings,
    initialThemeColor,
    initialCustomDomain,
  };

  if (!fullAccess) {
    adminData.teams=teams;
    adminData.rosterPlayers=[]; adminData.staff=[]; adminData.registrations=[];
    adminData.receipts=[]; adminData.inbox=[]; adminData.commissioner="";
    adminData.settings=null; adminData.gameEvents=[];
  }
  return <LeagueAdminShell data={adminData} initialTab={tab || "overview"} />;
}
