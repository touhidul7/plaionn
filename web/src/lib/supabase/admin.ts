import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "./server";
import { getSupabaseConfig } from "./config";
import {
  resolveAdminPermissions,
  type UserRoleGrant,
} from "@/lib/admin-permissions";

export function createServiceClient() {
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.NEXT_PUBLIC_SUPBASE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ROLE_KEY;
  if (!key) throw new Error("Server administration is not configured.");
  return createClient(getSupabaseConfig().url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getAdminAccess() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user, supabase, ...resolveAdminPermissions(null, null, []) };

  const userEmail = (user.email || "").toLowerCase().trim();
  const metadataRole = (user.app_metadata?.role || "").toLowerCase().trim();
  const isDeactivated =
    Boolean(user.user_metadata?.deactivated) ||
    Boolean((user as unknown as { banned_until?: string | null }).banned_until && Date.parse((user as unknown as { banned_until?: string }).banned_until || "") > Date.now());

  const grants: UserRoleGrant[] = Array.isArray(user.app_metadata?.grants)
    ? (user.app_metadata.grants as UserRoleGrant[])
    : [];

  const isExplicitSuperAdmin =
    !isDeactivated &&
    (userEmail === "admin@plaionn.com" ||
      userEmail === "shadhin@plaionn.com" ||
      userEmail === "touhiduliet@gmail.com" ||
      metadataRole === "super admin" ||
      metadataRole === "super_admin" ||
      metadataRole === "platform super admin");

  const isSuper = isExplicitSuperAdmin && metadataRole !== "league admin" && metadataRole !== "player";

  let memberships: { league_id: string; role: string }[] = [];
  if (!isDeactivated) {
    try {
      const db = createServiceClient();
      const { data } = await db
        .from("league_memberships")
        .select("league_id,role")
        .eq("user_id", user.id);
      if (data) memberships = data;
    } catch {
      try {
        const { data } = await supabase
          .from("league_memberships")
          .select("league_id,role")
          .eq("user_id", user.id);
        if (data) memberships = data;
      } catch {
        // Graceful fallback
      }
    }
  }

  const {data:platform}=await supabase.from("platform_administrators").select("role").eq("user_id",user.id).maybeSingle();
  const platformRole = platform?.role || (isSuper ? "super_admin" : null);
  return {
    user,
    supabase,
    ...resolveAdminPermissions(user.id, platformRole, memberships, grants, isDeactivated),
  };
}

export async function listAdminLeagues(access: Awaited<ReturnType<typeof getAdminAccess>>) {
  if (!access.user) return [];

  let db: ReturnType<typeof createServiceClient>;
  try {
    db = createServiceClient();
  } catch {
    db = access.supabase as unknown as ReturnType<typeof createServiceClient>;
  }

  try {
    const { data: leagues, error } = await db
      .from("leagues")
      .select("id,name,created_at,sandbox,primary_host,host_verified")
      .order("created_at", { ascending: false });

    if (error || !leagues) return [];

    let filteredLeagues = leagues;
    if (!access.isPlatformAdmin) {
      filteredLeagues = leagues.filter((l) => access.leagueIds.has(l.id));
    }

    const [{ data: seasons }, { data: entries }, { data: teams }, { data: memberships }, { data: metaRows }] =
      await Promise.all([
        db.from("seasons").select("id,league_id,name").order("name", { ascending: false }),
        db.from("team_entries").select("id,league_id,divisions(season_id)"),
        db.from("teams").select("league_id,id"),
        db.from("league_memberships").select("league_id,user_id,role").eq("role", "commissioner"),
        db
          .from("league_announcements")
          .select("league_id,message")
          .eq("title", "__LEAGUE_META__"),
      ]);

    const metaByLeague = new Map<
      string,
      { primaryDomain?: string; status?: string; operatorType?: string }
    >();
    for (const row of metaRows || []) {
      try {
        metaByLeague.set(row.league_id, JSON.parse(row.message));
      } catch {}
    }

    let userMap = new Map<string, string>();
    try {
      for (let page=1; ;page++) {
        const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
        if(error) break;
        for(const user of data.users) userMap.set(user.id,user.email||"");
        if(data.users.length<100) break;
      }
    } catch {
      // Ignored if listUsers is not permitted
    }

    return filteredLeagues.map((lg) => {
      const slug = lg.name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 10);
      const fallbackSubdomain = `${slug || "league"}.plaionn.brittosoft.online`;
      const meta = metaByLeague.get(lg.id) || {};
      const domain = lg.primary_host || meta.primaryDomain || fallbackSubdomain;
      const currentSeason = seasons?.find((s) => s.league_id === lg.id);
      const season = currentSeason?.name || "Winter 2026";
      const seasonEntries = currentSeason
        ? (entries || []).filter((e) => e.league_id === lg.id && (e.divisions as any)?.season_id === currentSeason.id)
        : (entries || []).filter((e) => e.league_id === lg.id);
      const totalLeagueTeams = (teams || []).filter((t) => t.league_id === lg.id).length;
      const teamCount = seasonEntries.length > 0 ? seasonEntries.length : totalLeagueTeams;
      const excludedTeamsCount = Math.max(0, totalLeagueTeams - seasonEntries.length);
      const commUserId = memberships?.find((m) => m.league_id === lg.id)?.user_id;
      const commissioner = (commUserId ? userMap.get(commUserId) : null) || "Unconfirmed";

      return {
        id: lg.id,
        name: lg.name,
        domain,
        fallbackSubdomain,
        season,
        commissioner,
        sandbox: Boolean(lg.sandbox),
        verified: Boolean(lg.host_verified),
        status: lg.sandbox ? "Demo" : meta.status || (lg.name.toLowerCase().includes("demo") ? "Demo" : "Active"),
        operatorType: meta.operatorType || "Internal",
        teams: teamCount,
        excludedTeamsCount,
      };
    });
  } catch {
    return [];
  }
}

export async function findAuthUser(email: string) {
  const db = createServiceClient();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error("Could not look up the commissioner.");
    const user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (user) return user;
    if (data.users.length < 100) return null;
  }
}
