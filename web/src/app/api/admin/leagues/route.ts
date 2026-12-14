import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServiceClient, findAuthUser, getAdminAccess, listAdminLeagues } from "@/lib/supabase/admin";

const input = z.object({
  name: z.string().trim().min(2).max(100),
  domain: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/).max(253),
  season: z.string().trim().min(2).max(100),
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

    // Direct insertion into real database tables: leagues, seasons, league_memberships
    const { data: newLeague, error: leagueErr } = await db
      .from("leagues")
      .insert({ name: value.name })
      .select("id, name")
      .single();

    if (leagueErr || !newLeague) {
      return NextResponse.json({ success: false, message: "Could not create league record in database." }, { status: 409 });
    }

    await Promise.all([
      db.from("seasons").insert({ league_id: newLeague.id, name: value.season }),
      db.from("league_memberships").upsert({ league_id: newLeague.id, user_id: user.id, role: "commissioner" }),
    ]);

    const slug = value.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10);
    const fallbackSubdomain = `${slug || "league"}.plaionn.brittosoft.online`;
    const domain = value.domain || fallbackSubdomain;
    const status = value.status || "Active";
    const operatorType = value.operatorType || "Internal";

    await db.from("league_announcements").insert({
      league_id: newLeague.id,
      title: "__LEAGUE_META__",
      message: JSON.stringify({ primaryDomain: domain, status, operatorType }),
      priority: "standard",
      is_pinned: false,
      expires_at: "2000-01-01T00:00:00.000Z",
    });

    return NextResponse.json({
      success: true,
      league: {
        id: newLeague.id,
        name: newLeague.name,
        domain,
        fallbackSubdomain,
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
      const conflict = allLeagues.find((lg) => lg.id !== id && lg.domain.toLowerCase() === primaryDomain);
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
