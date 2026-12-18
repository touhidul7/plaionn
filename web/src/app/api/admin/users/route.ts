import {captureInvite,testMode} from "@/lib/test-mode";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServiceClient, findAuthUser, getAdminAccess } from "@/lib/supabase/admin";
import {
  CANONICAL_ROLES,
  formatGrantScope,
  normalizeRoleLabel,
  type CanonicalRole,
  type UserRoleGrant,
} from "@/lib/admin-permissions";

const ACCESS_HISTORY_TITLE = "__ACCESS_HISTORY__";
const INTERNAL_EXPIRES_AT = "2000-01-01T00:00:00.000Z";
const INVITE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

const grantSchema = z.object({
  role: z.enum(CANONICAL_ROLES),
  organization: z.string().trim().max(120).nullable().optional(),
  leagueId: z.string().trim().max(120).nullable().optional(),
  leagueName: z.string().trim().max(120).nullable().optional(),
  teamEntryId: z.string().trim().max(120).nullable().optional(),
  teamName: z.string().trim().max(400).nullable().optional(),
  gameId: z.string().trim().max(120).nullable().optional(),
  gameLabel: z.string().trim().max(500).nullable().optional(),
  expiresAt: z.string().trim().max(60).nullable().optional(),
});

const inviteInput = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().toLowerCase(),
  grants: z.array(grantSchema).min(1),
  reason: z.string().trim().max(300).optional(),
});

const actionInput = z.object({
  id: z.uuid(),
  action: z.enum([
    "edit_access",
    "resend_invite",
    "revoke_invite",
    "remove_from_league",
    "deactivate_account",
    "reactivate_account",
  ]),
  name: z.string().trim().min(1).max(100).optional(),
  grants: z.array(grantSchema).optional(),
  leagueId: z.string().trim().optional(),
  reason: z.string().trim().max(300).optional(),
});

async function authorize() {
  const access = await getAdminAccess();
  if (!access.user || !access.isPlatformAdmin) {
    return {
      access: null,
      denied: NextResponse.json(
        { success: false, message: "Platform administrator access required." },
        { status: access.user ? 403 : 401 },
      ),
    };
  }
  return { access, denied: null };
}

async function validateGrantScope(grant: UserRoleGrant): Promise<string | null> {
  const db=createServiceClient();
  if (grant.role==="Platform Super Admin") return null;
  if (grant.role==="Organization Admin") {
    const {data}=await db.from("network_organizations").select("name").eq("name",grant.organization||"").single();
    return data ? null : "Choose an organization.";
  }
  if (grant.role==="Player" && !grant.leagueId) return null;
  const {data:league}=await db.from("leagues").select("name").eq("id",grant.leagueId||"").single();
  if (!league) return "Choose a league.";
  grant.leagueName=league.name;
  if (grant.role==="Team Manager") {
    const {data}=await db.from("team_entries").select("id").eq("league_id",grant.leagueId).eq("id",grant.teamEntryId||"").single();
    if (!data) return "Choose a team in this league and season.";
  }
  if (grant.role==="Referee" || grant.role==="Timekeeper") {
    const {data}=await db.from("games").select("id").eq("league_id",grant.leagueId).eq("id",grant.gameId||"").single();
    if (!data) return "Choose a game in this league.";
  }
  return null;
}

async function sandboxLeague(grants:UserRoleGrant[]) {
  const ids=[...new Set(grants.flatMap(g=>g.leagueId?[g.leagueId]:[]))];
  for(const id of ids) if(await testMode(id)) return id;
  return null;
}

function deriveUserGrants(
  user: { id: string; email?: string | null; app_metadata?:Record<string,unknown>; user_metadata?: Record<string, unknown> },
  memberships: { user_id: string; league_id: string; role: string; leagues?: unknown }[],
): UserRoleGrant[] {
  const metaGrants = Array.isArray(user.app_metadata?.grants)
    ? (user.app_metadata.grants as UserRoleGrant[])
    : [];
  if (metaGrants.length > 0) {
    return metaGrants.map((g) => ({
      ...g,
      role: normalizeRoleLabel(g.role),
    }));
  }

  const email = (user.email || "").toLowerCase();
  const metaRole = String(user.app_metadata?.role || "").toLowerCase();
  const isSuper =
    email === "admin@plaionn.com" ||
    email === "shadhin@plaionn.com" ||
    email === "touhiduliet@gmail.com" ||
    metaRole === "super admin" ||
    metaRole === "super_admin" ||
    metaRole === "platform super admin";

  if (isSuper) {
    return [{ role: "Platform Super Admin" }];
  }

  const userMemberships = memberships.filter((m) => m.user_id === user.id);
  if (userMemberships.length > 0) {
    return userMemberships.map((m) => {
      const leagueObj = m.leagues as { name?: string } | null;
      return {
        role: normalizeRoleLabel(m.role),
        leagueId: m.league_id,
        leagueName: leagueObj?.name || null,
      };
    });
  }

  if (user.app_metadata?.role) {
    const normalized = normalizeRoleLabel(String(user.app_metadata.role));
    const scope = user.user_metadata?.scope ? String(user.user_metadata.scope) : null;
    return [
      {
        role: normalized,
        leagueName: ["Commissioner", "League Admin", "Finance Manager"].includes(normalized) ? scope : null,
        teamName: normalized === "Team Manager" ? scope : null,
        gameLabel: ["Referee", "Timekeeper"].includes(normalized) ? scope : null,
      },
    ];
  }

  return [];
}

async function syncLeagueMemberships(
  db: ReturnType<typeof createServiceClient>,
  userId: string,
  previous: UserRoleGrant[],
  grants: UserRoleGrant[],
) {
  const { error } = await db.rpc("sync_admin_memberships", {
    target_user: userId,
    previous_grants: previous,
    desired_grants: grants.filter(g => !g.expiresAt || Date.parse(g.expiresAt) > Date.now()),
  });
  if (error) throw error;
}

async function logAccessHistory(
  db: ReturnType<typeof createServiceClient>,
  entry: {
    actorId: string;
    actorEmail: string;
    targetUserId: string;
    targetEmail: string;
    action: string;
    previousGrant: string;
    newGrant: string;
    reason: string;
  },
) {
  try {
    const { data: firstLeague } = await db.from("leagues").select("id").limit(1).maybeSingle();
    if (!firstLeague?.id) return;
    await db.from("league_announcements").insert({
      league_id: firstLeague.id,
      author_id: entry.actorId,
      title: ACCESS_HISTORY_TITLE,
      message: JSON.stringify({
        ...entry,
        createdAt: new Date().toISOString(),
      }),
      priority: "standard",
      is_pinned: false,
      expires_at: INTERNAL_EXPIRES_AT,
    });
  } catch {
    // Do not fail primary mutation if audit log insert hits optional schema constraints
  }
}

async function countActivePlatformOwners(db: ReturnType<typeof createServiceClient>, excludeUserId?: string): Promise<number> {
  let count = 0;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) break;
    for (const u of data.users) {
      if (excludeUserId && u.id === excludeUserId) continue;
      if (u.user_metadata?.deactivated) continue;
      const grants = deriveUserGrants(u, []);
      if (grants.some((g) => g.role === "Platform Super Admin")) {
        count++;
      }
    }
    if (data.users.length < 100) break;
  }
  return count;
}

export async function GET() {
  try {
    const { denied } = await authorize();
    if (denied) return denied;

    const db = createServiceClient();
    const [{ data: memberships }, { data: leagues }, { data: historyRows }] = await Promise.all([
      db.from("league_memberships").select("user_id,league_id,role,leagues(name)"),
      db.from("leagues").select("id,name").order("name"),
      db
        .from("league_announcements")
        .select("id,message,created_at")
        .eq("title", ACCESS_HISTORY_TITLE)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    const [orgs,entries,games,players]=await Promise.all([
      db.from("network_organizations").select("id,name").order("name"),
      db.from("team_entries").select("id,league_id,teams(name),divisions(name,seasons(name))"),
      db.from("games").select("id,league_id,starts_at,home_entry_id,away_entry_id,rinks(name,venues(name,time_zone))").order("starts_at"),
      db.from("players").select("owner_user_id,roster_memberships(team_entries(teams(name),divisions(seasons(name)),leagues(name)))").not("owner_user_id","is",null),
    ]);
    const teams=(entries.data||[]).map((t:any)=>({id:t.id,league:t.league_id,season:t.divisions?.seasons?.name,
      name:t.teams?.name,label:[t.teams?.name,t.divisions?.name,t.divisions?.seasons?.name].join(" · ")}));
    const options={organizations:orgs.data||[],teams,games:(games.data||[]).map((g:any)=>{
      const team=(id:string)=>teams.find(t=>t.id===id)?.name;
      return {id:g.id,league:g.league_id,label:[new Date(g.starts_at).toLocaleString("en-CA",{timeZone:g.rinks?.venues?.time_zone}),
        team(g.home_entry_id)+" vs "+team(g.away_entry_id),g.rinks?.venues?.name,g.rinks?.name].join(" · ")};
    })};
    const users = [];
    for (let page = 1; ; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
      if (error) throw error;
      for (const user of data.users) {
        const grants = deriveUserGrants(user, memberships || []);
        const isDeactivated = Boolean(user.user_metadata?.deactivated);
        const isRevoked = Boolean(user.user_metadata?.invite_revoked);
        const invitedAt = (user.user_metadata?.invited_at as string | undefined) || user.invited_at || user.created_at;
        const accountStatus: "Invited" | "Active" | "Deactivated" = isDeactivated
          ? "Deactivated"
          : user.last_sign_in_at
            ? "Active"
            : "Invited";
        const inviteExpired =
          accountStatus === "Invited" &&
          (isRevoked || (invitedAt ? Date.now() - Date.parse(invitedAt) > INVITE_EXPIRY_MS : false));

        users.push({
          id: user.id,
          email: user.email ?? "",
          name: user.user_metadata?.display_name || user.email?.split("@")[0] || "User",
          grants,
          linkedMemberships:players.data?.find(p=>p.owner_user_id===user.id)?.roster_memberships?.map((r:any)=>{
            const t=r.team_entries;
            return [t?.leagues?.name,t?.divisions?.seasons?.name,t?.teams?.name].join(" · ");
          }) || [],
          rolesSummary: grants.length > 0 ? grants.map((g) => g.role) : [],
          accessSummary: grants.length > 0 ? grants.map(formatGrantScope) : ["No access assigned"],
          accountStatus,
          inviteExpired,
          inviteRevoked: isRevoked,
          lastSignInAt: user.last_sign_in_at || null,
          invitedAt: invitedAt || null,
        });
      }
      if (data.users.length < 100) break;
    }

    const accessHistory = (historyRows || [])
      .map((row) => {
        try {
          return { id: row.id, ...JSON.parse(row.message) };
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    return NextResponse.json({
      success: true,
      users,
      leagues: leagues || [],options,
      accessHistory,
    });
  } catch {
    return NextResponse.json({ success: false, message: "Could not load users and access." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { access, denied } = await authorize();
    if (denied || !access?.user) return denied!;

    const parsed = inviteInput.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Invalid invitation details." }, { status: 400 });
    }
    const { name, email, grants, reason } = parsed.data;

    for (const g of grants) {
      const scopeErr = await validateGrantScope(g);
      if (scopeErr) {
        return NextResponse.json({ success: false, message: scopeErr }, { status: 400 });
      }
    }

    const db = createServiceClient();
    const testLeague=await sandboxLeague(grants);
    if(testLeague && grants.some(g=>g.leagueId!==testLeague || ["Platform Super Admin","Organization Admin"].includes(g.role)))
      return NextResponse.json({success:false,message:"Assign sandbox roles separately."},{status:400});
    const existing = await findAuthUser(email);
    if (testLeague && existing && !existing.app_metadata?.sandbox) {
      return NextResponse.json({success:false,message:"Choose a separate test account for this sandbox."},{status:409});
    }
    if (existing?.app_metadata?.sandbox && !testLeague) {
      return NextResponse.json({success:false,message:"Test accounts require a sandbox league."},{status:409});
    }

    let targetUser = existing;
    const previousGrants = existing ? deriveUserGrants(existing, (await db.from("league_memberships").select("user_id,league_id,role,leagues(name)").eq("user_id",existing.id)).data||[]) : [];
    const mergedGrants: UserRoleGrant[] = existing
      ? [
          ...previousGrants,
          ...grants.filter(
            (ng) =>
              !previousGrants.some(
                (pg) =>
                  pg.role === ng.role &&
                  (pg.leagueId || "") === (ng.leagueId || "") &&
                  (pg.teamEntryId || "") === (ng.teamEntryId || "") &&
                  (pg.gameId || "") === (ng.gameId || "") &&
                  (pg.organization || "") === (ng.organization || ""),
              ),
          ),
        ]
      : grants;

    if (!targetUser && testLeague) {
      const {data,error}=await db.auth.admin.createUser({email,app_metadata:{sandbox:true},user_metadata:{display_name:name,grants:mergedGrants}});
      if(error || !data.user) return NextResponse.json({success:false,message:"Unable to create the test user."},{status:409});
      targetUser=data.user;
    }
    if (!targetUser) {
      const inviteResult = await db.auth.admin.inviteUserByEmail(email, {
        redirectTo: `${request.nextUrl.origin}/reset-password`,
        data: {
          display_name: name,
          role: mergedGrants[0]?.role || "Player",
          grants: mergedGrants,
          invited_at: new Date().toISOString(),
          invite_revoked: false,
          deactivated: false,
        },
      });
      if (inviteResult.data?.user) {
        targetUser = inviteResult.data.user;
      } else {
        const createResult = await db.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: {
            display_name: name,
            role: mergedGrants[0]?.role || "Player",
            grants: mergedGrants,
            invited_at: new Date().toISOString(),
            invite_revoked: false,
            deactivated: false,
          },
        });
        if (createResult.data?.user) {
          targetUser = createResult.data.user;
          await db.auth.resetPasswordForEmail(email, {
            redirectTo: `${request.nextUrl.origin}/reset-password`,
          });
        } else {
          return NextResponse.json(
            { success: false, message: inviteResult.error?.message || "Invitation failed." },
            { status: 502 },
          );
        }
      }
    } else {
      await db.auth.admin.updateUserById(targetUser.id, {
        user_metadata: {
          ...(targetUser.user_metadata || {}),
          display_name: targetUser.user_metadata?.display_name || name,
          role: mergedGrants[0]?.role || "Player",
          grants: mergedGrants,
          invite_revoked: false,
        },
      });
    }

    if(testLeague) await captureInvite(testLeague,email,mergedGrants.map(g=>g.role+" · "+formatGrantScope(g)).join(", "));
    const {error: grantError} = await db.auth.admin.updateUserById(targetUser.id,{app_metadata:{...targetUser.app_metadata,grants:mergedGrants}});
    if (grantError) throw grantError;
    await syncLeagueMemberships(db, targetUser.id, previousGrants, mergedGrants);
    await logAccessHistory(db, {
      actorId: access.user.id,
      actorEmail: access.user.email || "admin",
      targetUserId: targetUser.id,
      targetEmail: email,
      action: existing ? "add_access_to_existing_account" : "invite_user",
      previousGrant: previousGrants.map((g) => `${g.role} (${formatGrantScope(g)})`).join("; ") || "None",
      newGrant: mergedGrants.map((g) => `${g.role} (${formatGrantScope(g)})`).join("; ") || "No access assigned",
      reason: reason || (existing ? "Added access to existing account" : "Initial user invitation"),
    });

    return NextResponse.json({
      success: true,
      message: testLeague ? "Invitation saved in the test inbox." : existing
        ? `Added access to existing account for ${email}.`
        : `Invitation sent to ${email}.`,
    });
  } catch {
    return NextResponse.json({ success: false, message: "Could not save the invitation. Please retry." }, { status: 503 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { access, denied } = await authorize();
    if (denied || !access?.user) return denied!;

    const parsed = actionInput.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Invalid access update request." }, { status: 400 });
    }
    const { id, action, name, grants, leagueId, reason } = parsed.data;
    const db = createServiceClient();

    const { data: userLookup, error: lookupErr } = await db.auth.admin.getUserById(id);
    if (lookupErr || !userLookup?.user) {
      return NextResponse.json({ success: false, message: "User not found." }, { status: 404 });
    }
    const target = userLookup.user;
    const previousGrants = deriveUserGrants(target,(await db.from("league_memberships").select("user_id,league_id,role,leagues(name)").eq("user_id",id)).data||[]);
    const prevSummary = previousGrants.map((g) => `${g.role} (${formatGrantScope(g)})`).join("; ") || "No access assigned";

    let nextGrants = previousGrants;
    let nextMeta: Record<string, unknown> = { ...(target.user_metadata || {}) };
    let msg = "Access updated.";

    if (action === "edit_access") {
      if (!grants) {
        return NextResponse.json({ success: false, message: "Grants list is required." }, { status: 400 });
      }
      for (const g of grants) {
        const scopeErr = await validateGrantScope(g);
        if (scopeErr) return NextResponse.json({ success: false, message: scopeErr }, { status: 400 });
      }
      for (const grant of grants) {
        const globalRole = grant.role === "Platform Super Admin" || grant.role === "Organization Admin";
        const sandbox = grant.leagueId ? await testMode(grant.leagueId) : false;
        if (sandbox !== Boolean(target.app_metadata?.sandbox) || (sandbox && globalRole)) {
          return NextResponse.json({success:false,message:"Keep test accounts and live assignments separate."},{status:400});
        }
      }
      const hadSuper = previousGrants.some((g) => g.role === "Platform Super Admin");
      const hasSuper = grants.some((g) => g.role === "Platform Super Admin");
      if (hadSuper && !hasSuper) {
        const otherOwners = await countActivePlatformOwners(db, target.id);
        if (otherOwners === 0) {
          return NextResponse.json(
            { success: false, message: "Cannot remove Platform Super Admin from the last active platform owner." },
            { status: 400 },
          );
        }
      }
      nextGrants = grants;
      nextMeta = {
        ...nextMeta,
        ...(name ? { display_name: name } : {}),
        role: nextGrants[0]?.role || "Player",
        grants: nextGrants,
      };
      msg = `Updated access for ${target.email}.`;
    } else if (action === "resend_invite") {
      const testLeague=await sandboxLeague(previousGrants);
      if(testLeague) await captureInvite(testLeague,target.email||"","Invitation reminder");
      else if(!target.app_metadata?.sandbox) await db.auth.resetPasswordForEmail(target.email || "", {
        redirectTo: `${request.nextUrl.origin}/reset-password`,
      });
      nextMeta = {
        ...nextMeta,
        invited_at: new Date().toISOString(),
        invite_revoked: false,
      };
      msg = testLeague ? "Reminder saved in test inbox." : `Invitation re-sent to ${target.email}.`;
    } else if (action === "revoke_invite") {
      nextGrants = [];
      nextMeta = {
        ...nextMeta,
        invite_revoked: true,
        grants: [],
        role: "Player",
      };
      msg = `Invitation revoked for ${target.email}.`;
    } else if (action === "remove_from_league") {
      if (!leagueId) {
        return NextResponse.json({ success: false, message: "League ID is required." }, { status: 400 });
      }
      nextGrants = previousGrants.filter((g) => g.leagueId !== leagueId);
      nextMeta = {
        ...nextMeta,
        grants: nextGrants,
        role: nextGrants[0]?.role || "Player",
      };
      msg = `Removed ${target.email} from league.`;
    } else if (action === "deactivate_account") {
      const isSuper = previousGrants.some((g) => g.role === "Platform Super Admin");
      if (isSuper) {
        const otherOwners = await countActivePlatformOwners(db, target.id);
        if (otherOwners === 0) {
          return NextResponse.json(
            { success: false, message: "Cannot deactivate the last active platform owner." },
            { status: 400 },
          );
        }
      }
      nextMeta = { ...nextMeta, deactivated: true };
      await db.auth.admin.updateUserById(target.id, {
        ban_duration: "876000h",
        user_metadata: nextMeta,
      });
      msg = `Deactivated ${target.email}. Active sessions and permissions are now blocked.`;
    } else if (action === "reactivate_account") {
      nextMeta = { ...nextMeta, deactivated: false };
      await db.auth.admin.updateUserById(target.id, {
        ban_duration: "none",
        user_metadata: nextMeta,
      });
      msg = `Reactivated ${target.email}.`;
    }

    if (action !== "deactivate_account" && action !== "reactivate_account") {
      const {error} = await db.auth.admin.updateUserById(target.id, { user_metadata: nextMeta,app_metadata:{...target.app_metadata,grants:nextGrants} });
      if (error) throw error;
    }
    if (["edit_access", "revoke_invite", "remove_from_league"].includes(action)) {
      await syncLeagueMemberships(db, target.id, previousGrants, nextGrants);
    }

    await logAccessHistory(db, {
      actorId: access.user.id,
      actorEmail: access.user.email || "admin",
      targetUserId: target.id,
      targetEmail: target.email || "",
      action,
      previousGrant: prevSummary,
      newGrant: nextGrants.map((g) => `${g.role} (${formatGrantScope(g)})`).join("; ") || "No access assigned",
      reason: reason || action.replace(/_/g, " "),
    });

    return NextResponse.json({ success: true, message: msg });
  } catch {
    return NextResponse.json({ success: false, message: "Could not update user access." }, { status: 503 });
  }
}
