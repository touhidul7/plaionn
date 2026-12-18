import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServiceClient, findAuthUser, getAdminAccess, listAdminLeagues } from "@/lib/supabase/admin";

const input = z.object({
  name: z.string().trim().min(2).max(100),
  domain: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/).max(253),
  season: z.string().trim().min(2).max(100),
  sandbox: z.boolean().default(false),
  commissioner: z.email().toLowerCase(),
  status: z.enum(["Draft", "Active", "Inactive", "Archived", "Demo"]).optional(),
  operatorType: z.enum(["Internal", "External"]).optional(),
  legacyId: z.string().regex(/^league-custom-[a-z0-9-]+$/).max(120).optional(),
});

const patchInput = z.object({
  id: z.string().min(1),
  status: z.enum(["Draft", "Active", "Inactive", "Archived", "Demo"]).optional(),
  operatorType: z.enum(["Internal", "External"]).optional(),
  primaryDomain: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/).max(253).optional(),
});

export async function GET() {
  try {
    const access = await getAdminAccess();
    if (!access.user) return NextResponse.json({ success: false }, { status: 401 });
    return NextResponse.json({ success: true, leagues: await listAdminLeagues(access) });
  } catch {
    return NextResponse.json({ success: false, message: "Could not load leagues. Check the database setup." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const access = await getAdminAccess();
    if (!access.isPlatformAdmin) return NextResponse.json({ success: false, message: "Platform administrator access required." }, { status: access.user ? 403 : 401 });
    const parsed = input.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ success: false, message: "Enter a league name, valid domain, season, and commissioner email." }, { status: 400 });
    const value = parsed.data;
    const db = createServiceClient();

    // Unique hostname validation across existing leagues
    const existingLeagues = await listAdminLeagues(access);
    const duplicateHost = existingLeagues.find(
      (lg) => lg.domain.toLowerCase() === value.domain || lg.fallbackSubdomain?.toLowerCase() === value.domain,
    );
    if (duplicateHost) {
      return NextResponse.json(
        { success: false, message: `Hostname "${value.domain}" is already assigned to ${duplicateHost.name}. Hostnames must be unique.` },
        { status: 409 },
      );
    }

    let user = await findAuthUser(value.commissioner);
    if (!user && value.legacyId) return NextResponse.json({ success: false, message: "The previous invite has no matching account. Create this league again to send a new invite." }, { status: 409 });
    const sandbox = value.sandbox || value.status === "Demo";
    if (user && Boolean(user.app_metadata?.sandbox) !== sandbox) {
      return NextResponse.json({success:false,message:"Use separate commissioner accounts for sandbox and live leagues."},{status:409});
    }
    if (!user && sandbox) {
      const created = await db.auth.admin.createUser({email:value.commissioner,app_metadata:{sandbox:true}});
      if (!created.data.user) return NextResponse.json({success:false,message:"Could not create the test commissioner."},{status:409});
      user = created.data.user;
    }
    if (!user) {
      const result = await db.auth.admin.inviteUserByEmail(value.commissioner, { redirectTo: `${request.nextUrl.origin}/reset-password`, data: { display_name: value.commissioner.split("@")[0] } });
      if (result.error || !result.data.user) {
        // Fallback: createUser if inviteUserByEmail is disabled
        const createRes = await db.auth.admin.createUser({
          email: value.commissioner,
          email_confirm: true,
          user_metadata: { display_name: value.commissioner.split("@")[0] },
        });
        if (createRes.data?.user) {
          user = createRes.data.user;
          await db.auth.resetPasswordForEmail(value.commissioner, { redirectTo: `${request.nextUrl.origin}/reset-password` });
        } else {
          return NextResponse.json({ success: false, message: "Could not invite the commissioner. No league was created." }, { status: 502 });
        }
      } else {
        user = result.data.user;
      }
    }

    const slug = value.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10);
    const fallbackSubdomain = `${slug || "league"}.plaionn.brittosoft.online`;
    const domain = value.domain || fallbackSubdomain;
    const status = sandbox ? "Demo" : value.status || "Active";
    const operatorType = value.operatorType || "Internal";

    const {data:id,error} = await db.rpc("setup_league",{
      league_name:value.name,host_name:domain,season_name:value.season,commissioner_id:user.id,
      recipient:value.commissioner,test_mode:sandbox,managed:/^[a-z0-9-]+\.plaionn\.brittosoft\.online$/.test(domain),
      metadata:{primaryDomain:domain,status,operatorType},
    });
    if (error || !id) return NextResponse.json({success:false,message:"Check the hostname and commissioner assignment. League setup was rolled back."},{status:409});

    return NextResponse.json({
      success: true,
      league: {
        id,
        name: value.name,
        domain,
        fallbackSubdomain,
        verified:/^[a-z0-9-]+\.plaionn\.brittosoft\.online$/.test(domain),
        season: value.season,
        commissioner: value.commissioner,
        status,
        operatorType,
        teams: 0,
        excludedTeamsCount: 0,
      },
    });
  } catch {
    return NextResponse.json({ success: false, message: "League administration is unavailable. Check the server configuration and database migrations." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const access = await getAdminAccess();
    if (!access.isPlatformAdmin) {
      return NextResponse.json({ success: false, message: "Platform administrator access required." }, { status: access.user ? 403 : 401 });
    }

    const leagueId = request.nextUrl.searchParams.get("id");
    if (!leagueId) {
      return NextResponse.json({ success: false, message: "League ID is required." }, { status: 400 });
    }

    const db = createServiceClient();

    // Cascading delete of all dependent records for this league
    await Promise.all([
      db.from("game_events").delete().eq("league_id", leagueId),
      db.from("games").delete().eq("league_id", leagueId),
      db.from("team_entries").delete().eq("league_id", leagueId),
      db.from("teams").delete().eq("league_id", leagueId),
      db.from("divisions").delete().eq("league_id", leagueId),
      db.from("seasons").delete().eq("league_id", leagueId),
      db.from("league_memberships").delete().eq("league_id", leagueId),
    ]);

    const { error } = await db.from("leagues").delete().eq("id", leagueId);
    if (error) {
      return NextResponse.json({ success: false, message: error.message || "Could not delete league." }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: "League deleted successfully." });
  } catch (err: unknown) {
    return NextResponse.json({ success: false, message: err instanceof Error ? err.message : "Failed to delete league." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const access = await getAdminAccess();
    if (!access.isPlatformAdmin) {
      return NextResponse.json({ success: false, message: "Platform administrator access required." }, { status: access.user ? 403 : 401 });
    }
    const parsed = patchInput.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Invalid league update." }, { status: 400 });
    }
    const { id, status, operatorType, primaryDomain } = parsed.data;
    const db = createServiceClient();

    if (primaryDomain) {
      const allLeagues = await listAdminLeagues(access);
      const conflict = allLeagues.find((lg) => lg.id !== id && (lg.domain.toLowerCase() === primaryDomain || lg.fallbackSubdomain === primaryDomain));
      if (conflict) {
        return NextResponse.json(
          { success: false, message: `Hostname "${primaryDomain}" is already assigned to ${conflict.name}.` },
          { status: 409 },
        );
      }
    }

    const { data: existing } = await db
      .from("league_announcements")
      .select("id, message")
      .eq("league_id", id)
      .eq("title", "__LEAGUE_META__")
      .maybeSingle();

    if (primaryDomain || status === "Demo") {
      const {error} = await db.from("leagues").update({
        ...(primaryDomain ? {primary_host:primaryDomain,host_verified:/^[a-z0-9-]+\.plaionn\.brittosoft\.online$/.test(primaryDomain)} : {}),
        ...(status==="Demo" ? {sandbox:true} : {}),
      }).eq("id",id);
      if (error) return NextResponse.json({success:false,message:"Could not save league settings."},{status:409});
    }
    const prev = existing ? (() => { try { return JSON.parse(existing.message); } catch { return {}; } })() : {};
    const nextMeta = {
      ...prev,
      ...(status ? { status } : {}),
      ...(operatorType ? { operatorType } : {}),
      ...(primaryDomain ? { primaryDomain } : {}),
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
      await db.from("league_announcements").update({ message: JSON.stringify(nextMeta) }).eq("id", existing.id);
    } else {
      await db.from("league_announcements").insert({
        league_id: id,
        title: "__LEAGUE_META__",
        message: JSON.stringify(nextMeta),
        priority: "standard",
        is_pinned: false,
        expires_at: "2000-01-01T00:00:00.000Z",
      });
    }

    return NextResponse.json({ success: true, message: "League metadata updated." });
  } catch {
    return NextResponse.json({ success: false, message: "Could not update league metadata." }, { status: 503 });
  }
}
