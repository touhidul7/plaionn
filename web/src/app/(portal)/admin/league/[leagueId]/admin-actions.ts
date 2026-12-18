"use server";

import { revalidatePath } from "next/cache";
import { testMode } from "@/lib/test-mode";
import { adminFailure } from "@/lib/admin-errors";
import { previewRoster, playerRow } from "@/lib/admin-import";
import { bulkImportScheduleAction, type BulkImportItem } from "@/app/(portal)/schedule/import-schedule-action";
import { venueSchema,rinkSchema } from "@/lib/schedule-schema";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAdminAccess, createServiceClient } from "@/lib/supabase/admin";

export interface AdminActionResult {
  success: boolean;
  message: string;
}

export async function addStaffMemberAction({
  leagueId,
  email,
  role,
}: {
  leagueId: string;
  email: string;
  role: string;
}): Promise<AdminActionResult> {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { success: false, message: "Enter a valid email address." };
  }

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Super Admin or Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);

  const {error}=await supabase.rpc("add_league_member_by_email",{
    target_league:leagueId,target_email:cleanEmail,target_role:role||"commissioner",
  });
  if (error) return adminFailure(error);
  revalidatePath("/admin/league/"+leagueId);
  return {success:true,message:"Staff assignment saved."};
}

export async function removeStaffMemberAction({
  leagueId,
  userId,
  role,
}: {
  leagueId: string;
  userId: string;
  role: string;
}): Promise<AdminActionResult> {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Super Admin or Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  const {error}=await supabase.rpc("remove_league_member",{
    target_league:leagueId,target_user:userId,target_role:role,
  });
  if (error) return adminFailure(error);

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: "Staff member removed from this league." };
}

export async function saveLeagueDomainAction({
  leagueId,
  domain,
}: {
  leagueId: string;
  domain: string;
}): Promise<AdminActionResult> {
  const cleanDomain = (domain || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!cleanDomain) {
    return { success: false, message: "Enter a valid domain name." };
  }

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Authentication required to update domain." };
  }

  let db: any;
  try {
    db = createServiceClient();
  } catch {
    db = access.supabase;
  }

  // Persist domain in system theme record
  const { data: existing } = await db
    .from("league_announcements")
    .select("id, message")
    .eq("league_id", leagueId)
    .eq("title", "__LEAGUE_THEME__")
    .order("created_at", { ascending: false })
    .limit(1);

  let existingData: Record<string, any> = {};
  if (existing && existing[0]?.message) {
    try {
      existingData = JSON.parse(existing[0].message);
    } catch { }
  }

  const newPayload = JSON.stringify({
    ...existingData,
    domain: cleanDomain,
    updatedAt: new Date().toISOString(),
  });

  if (existing && existing.length > 0) {
    await db
      .from("league_announcements")
      .update({
        message: newPayload,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing[0].id);
  } else {
    await db
      .from("league_announcements")
      .insert({
        league_id: leagueId,
        title: "__LEAGUE_THEME__",
        message: newPayload,
        priority: "standard",
      });
  }

  revalidatePath(`/admin/league/${leagueId}`);
  return {
    success: true,
    message: `Domain "${cleanDomain}" saved as a proposal. Verification is required before routing.`,
  };
}

export async function createSeasonAction({
  leagueId,
  name,
}: {
  leagueId: string;
  name: string;
}): Promise<AdminActionResult> {
  const cleanName = (name || "").trim();
  if (cleanName.length < 2) return { success: false, message: "Season name must be at least 2 characters." };

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  const { data: newSeason, error } = await supabase
    .from("seasons")
    .insert({ league_id: leagueId, name: cleanName })
    .select("id")
    .single();

  if (error) return { success: false, message: error.message };

  if (newSeason?.id) {
    const today = new Date().toISOString().split("T")[0];
    const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().split("T")[0];
    await supabase.from("season_settings").insert({
      season_id: newSeason.id,
      league_id: leagueId,
      roster_limit: 20,
      period_count: 3,
      period_minutes: 20,
      clock_mode: "stop",
      win_points: 2,
      tie_points: 1,
      loss_points: 0,
      overtime_loss_points: 1,
      billing_model: "both",
      currency: "CAD",
      team_fee_cents: 100000,
      player_fee_cents: 15000,
      registration_opens: today,
      registration_closes: nextYear,
      registration_enabled: true,
      standings_tiebreakers: ["wins", "goal_difference", "goals_for", "head_to_head", "fewest_penalties"],
    });
  }

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Season "${cleanName}" created.` };
}

export async function createDivisionAction({
  leagueId,
  seasonId,
  name,
}: {
  leagueId: string;
  seasonId: string;
  name: string;
}): Promise<AdminActionResult> {
  const cleanName = (name || "").trim();
  if (cleanName.length < 2) return { success: false, message: "Division name must be at least 2 characters." };

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  const { error } = await supabase
    .from("divisions")
    .insert({ league_id: leagueId, season_id: seasonId, name: cleanName });

  if (error) return { success: false, message: error.message };

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Division "${cleanName}" created.` };
}

export async function createTeamAction({
  leagueId,
  divisionId,
  name,
}: {
  leagueId: string;
  divisionId: string;
  name: string;
}): Promise<AdminActionResult> {
  const cleanName = (name || "").trim();
  if (cleanName.length < 2) return { success: false, message: "Team name must be at least 2 characters." };

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  const { error } = await supabase.rpc("create_team_with_entry", {
    target_league: leagueId,
    target_division: divisionId,
    team_name: cleanName,
  });

  if (error) return { success: false, message: error.message };

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Team "${cleanName}" added successfully.` };
}

export async function updateTeamAction({
  leagueId,
  entryId,
  teamId,
  name,
  divisionId,
}: {
  leagueId: string;
  entryId: string;
  teamId: string;
  name: string;
  divisionId?: string;
}): Promise<AdminActionResult> {
  const cleanName = (name || "").trim();
  if (cleanName.length < 2) return { success: false, message: "Team name must be at least 2 characters." };

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  // Update team name
  if (teamId) {
    await supabase.from("teams").update({ name: cleanName }).eq("id", teamId);
  }
  // Update entry division if provided
  if (divisionId && entryId) {
    await supabase.from("team_entries").update({ division_id: divisionId }).eq("id", entryId);
  }

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Team details updated.` };
}

export async function saveLeagueBrandingAction({
  leagueId,
  primaryColor,
  secondaryColor,
}: {
  leagueId: string;
  primaryColor: string;
  secondaryColor?: string;
}): Promise<AdminActionResult> {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Authentication required to update league branding." };
  }

  let db: any;
  try {
    db = createServiceClient();
  } catch {
    db = access.supabase;
  }

  // Persist branding colors into system theme record
  const { data: existing } = await db
    .from("league_announcements")
    .select("id, message")
    .eq("league_id", leagueId)
    .eq("title", "__LEAGUE_THEME__")
    .order("created_at", { ascending: false })
    .limit(1);

  let existingData: Record<string, any> = {};
  if (existing && existing[0]?.message) {
    try {
      existingData = JSON.parse(existing[0].message);
    } catch { }
  }

  const newPayload = JSON.stringify({
    ...existingData,
    primaryColor,
    updatedAt: new Date().toISOString(),
  });

  let error;
  if (existing && existing.length > 0) {
    const res = await db
      .from("league_announcements")
      .update({
        message: newPayload,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing[0].id);
    error = res.error;
  } else {
    const res = await db
      .from("league_announcements")
      .insert({
        league_id: leagueId,
        title: "__LEAGUE_THEME__",
        message: newPayload,
        priority: "standard",
      });
    error = res.error;
  }

  if (error) {
    return { success: false, message: `Failed to save branding: ${error.message}` };
  }

  revalidatePath(`/admin/league/${leagueId}`);
  revalidatePath("/", "layout");
  revalidatePath("/schedule");
  return { success: true, message: `League branding color palette updated to ${primaryColor}.` };
}

export async function createGameAction(input: BulkImportItem & {leagueId:string}) {
  const result = await bulkImportScheduleAction({leagueId:input.leagueId,games:[input]});
  return { success:result.success, message:result.errors[0] || (result.importedCount ? "Game saved." : "Game already scheduled.") };
}

export async function addRinkAction(leagueId:string, form:FormData) {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) return {success:false,message:"Commissioner access required."};
  const fields = Object.fromEntries(form);
  const existing = rinkSchema.safeParse({venue_id:fields.venue_id,name:fields.rink_name});
  const venue = venueSchema.safeParse(fields);
  if (existing.success) {
    const {data} = await access.supabase.from("venues").select("id").eq("league_id",leagueId).eq("id",existing.data.venue_id).maybeSingle();
    if (!data) return {success:false,message:"Choose an arena in this league."};
  }
  const result = existing.success
    ? await access.supabase.rpc("create_rink",{target_venue:existing.data.venue_id,rink_name:existing.data.name})
    : venue.success ? await access.supabase.rpc("create_venue",{target_league:leagueId,venue_name:venue.data.name,venue_address:venue.data.address,zone:venue.data.time_zone,first_rink:venue.data.rink_name}) : null;
  if (!result) return {success:false,message:"Check arena, time zone and rink."};
  if (result.error) return adminFailure(result.error);
  revalidatePath("/admin/league/"+leagueId);
  return {success:true,message:"Rink saved."};
}

export async function updateSeasonAction({
  leagueId,
  seasonId,
  name,
}: {
  leagueId: string;
  seasonId: string;
  name: string;
}): Promise<AdminActionResult> {
  const cleanName = (name || "").trim();
  if (cleanName.length < 2) return { success: false, message: "Season name must be at least 2 characters." };

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  const { error } = await supabase.from("seasons").update({ name: cleanName }).eq("id", seasonId).eq("league_id", leagueId);
  if (error) return { success: false, message: error.message };

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Season updated to "${cleanName}".` };
}

export async function updateDivisionAction({
  leagueId,
  divisionId,
  seasonId,
  name,
}: {
  leagueId: string;
  divisionId: string;
  seasonId?: string;
  name: string;
}): Promise<AdminActionResult> {
  const cleanName = (name || "").trim();
  if (cleanName.length < 2) return { success: false, message: "Division name must be at least 2 characters." };

  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const supabase = await createSupabaseServerClient(true);
  const updates: Record<string, any> = { name: cleanName };
  if (seasonId) updates.season_id = seasonId;

  const { error } = await supabase.from("divisions").update(updates).eq("id", divisionId).eq("league_id", leagueId);
  if (error) return { success: false, message: error.message };

  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Division updated to "${cleanName}".` };
}

export async function createRosterPlayerAction({
  leagueId,
  teamEntryId,
  playerName,
  jerseyNumber,
  position,
  status,
  email,
}: {
  leagueId: string;
  teamEntryId: string;
  playerName: string;
  jerseyNumber?: number;
  position?: string;
  status?: string;
  email?: string;
}): Promise<AdminActionResult> {
  const row = playerRow.safeParse({entry:teamEntryId,name:playerName,number:jerseyNumber,position:position || "F",email});
  if (!teamEntryId || !row.success) return {success:false,message:"Check the team, name, number, position and email."};
  return saveRoster(leagueId,null,[row.data]);
}

async function saveRoster(leagueId:string,divisionId:string|null,items:unknown[]) {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) return {success:false,message:"Commissioner access required."};
  const {data,error} = await access.supabase.rpc("save_admin_roster",{target_league:leagueId,target_division:divisionId,items});
  if (error) return adminFailure(error);
  revalidatePath("/admin/league/"+leagueId);
  revalidatePath("/teams");
  return {success:true,message:data+" added, "+(items.length-data)+" already on roster."};
}

export async function startLeagueGameAction(leagueId: string, gameId: string): Promise<AdminActionResult> {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }
  const { error } = await access.supabase.rpc("start_league_game", {
    target_league: leagueId, target_game: gameId,
  });
  if (error) return adminFailure(error);
  revalidatePath("/admin/league/" + leagueId);
  revalidatePath("/schedule");
  revalidatePath("/schedule/" + gameId + "/live");
  return {success: true, message: "Game started."};
}

export async function recordGamePlayEventAction(play: {
  leagueId: string;
  gameId: string;
  clientEventId: string;
  eventKind: "goal" | "penalty";
  teamEntryId: string;
  playerId: string;
  assistOneId?: string;
  assistTwoId?: string;
  penaltyMinutes?: number;
  clockSecondsRemaining: number;
  period: number;
}): Promise<AdminActionResult> {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(play.leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }
  if (!play.playerId) return {success:false, message:"Select a player."};
  const {data:game} = await createServiceClient().from("games").select("started_at")
    .eq("id",play.gameId).eq("league_id",play.leagueId).eq("status","scheduled").maybeSingle();
  if (!game?.started_at) return {success:false,message:"Start this game before recording a play."};
  const {error} = await access.supabase.rpc("add_game_event", {
    target_game: play.gameId, client_event: play.clientEventId, event_type: play.eventKind,
    target_entry: play.teamEntryId, target_period: play.period, clock_remaining: play.clockSecondsRemaining,
    target_player: play.playerId, assist_one: play.assistOneId || null, assist_two: play.assistTwoId || null,
    penalty_duration: play.penaltyMinutes ?? null,
  });
  if (error) return adminFailure(error);
  revalidatePath("/admin/league/" + play.leagueId);
  revalidatePath("/schedule");
  revalidatePath("/schedule/" + play.gameId + "/live");
  revalidatePath("/schedule/" + play.gameId + "/scorekeeping");
  return {success:true,message:"Play recorded."};
}

export async function bulkImportTeamsAndRostersAction({
  leagueId,
  divisionId,
  csvData,
}: {
  leagueId: string;
  divisionId: string;
  csvData: string;
}): Promise<AdminActionResult> {
  const preview = previewRoster(csvData);
  if (!divisionId || preview.errors.length || !preview.rows.length)
    return {success:false,message:preview.errors[0] || "Select a division and paste roster rows."};
  return saveRoster(leagueId,divisionId,preview.rows);
}

export async function recordPaymentAction(leagueId:string,entry:string,player:string|null,form:FormData) {
  const access = await getAdminAccess();
  if (!access.user || !access.canViewFinance(leagueId)) return {success:false,message:"Finance access required."};
  const {error} = await access.supabase.rpc("record_league_receipt",{
    lid:leagueId,entry,player,amount:Math.round(Number(form.get("amount"))*100),
    channel:String(form.get("method")),ref:String(form.get("reference") || ""),reverse_id:form.get("reverse") || null,
  });
  if (error) return adminFailure(error);
  revalidatePath("/admin/league/"+leagueId);
  return {success:true,message:form.has("reverse") ? "Payment reversed." : "Payment recorded."};
}

export async function saveTeamBillingConfigAction({
  leagueId,
  entryId,
  teamName,
  paymentMethod,
  teamFeeCents,
  playerFeeCents,
  managerEmail,
  createGhlInvoiceNow = false,
}: {
  leagueId: string;
  entryId: string;
  teamName: string;
  paymentMethod: "team_manager" | "players";
  teamFeeCents: number;
  playerFeeCents: number;
  managerEmail?: string;
  createGhlInvoiceNow?: boolean;
}): Promise<AdminActionResult> {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const db = createServiceClient();
  const {data:entry} = await db.from("team_entries").select("id").eq("id",entryId).eq("league_id",leagueId).single();
  if (!entry) return {success:false,message:"Choose a team in this league."};
  if (createGhlInvoiceNow && (await testMode(leagueId) || !managerEmail?.trim() || teamFeeCents<=0))
    return {success:false,message:"Live invoices require live mode, a billing email and a positive fee."};
  let ghlMessage = "";
  let ghlInvoiceId: string | undefined;

  if (createGhlInvoiceNow && paymentMethod === "team_manager" && managerEmail && teamFeeCents > 0) {
    const { createGhlInvoice } = await import("@/lib/ghl");
    const { GHL_INVOICE_RECORD_TITLE } = await import("@/lib/ghl-billing");
    const cleanMgrEmail = managerEmail.trim().toLowerCase();
    const ghlRes = await createGhlInvoice({
      email: cleanMgrEmail,
      contactName: `${teamName} Manager`,
      title: `${teamName} — Team Season Fee`,
      amountCents: teamFeeCents,
    });
    if (ghlRes.success && ghlRes.invoiceId) {
      ghlInvoiceId = ghlRes.invoiceId;
      ghlMessage = ` · ${ghlRes.message}`;
      await db.from("league_announcements").insert({
        league_id: leagueId,
        team_entry_id: entryId,
        author_id: access.user.id,
        title: GHL_INVOICE_RECORD_TITLE,
        message: JSON.stringify({
          invoiceId: ghlRes.invoiceId,
          invoiceUrl: ghlRes.invoiceUrl || null,
          leagueId,
          teamEntryId: entryId,
          teamName,
          recipientType: "team_manager",
          recipientEmail: cleanMgrEmail,
          recipientName: `${teamName} Manager`,
          playerId: null,
          userId: null,
          amountCents: teamFeeCents,
          paidCents: 0,
          status: "unpaid",
          createdAt: new Date().toISOString(),
          paidAt: null,
        }),
        priority: "standard",
        is_pinned: false,
        expires_at: "2000-01-01T00:00:00.000Z",
      });
    } else {
      return {success:false,message:"GoHighLevel could not create the invoice. Check the recipient and provider settings."};
    }
  }

  const payload = {
    entryId,
    paymentMethod,
    teamFeeCents: Math.max(0, Math.round(teamFeeCents || 0)),
    playerFeeCents: Math.max(0, Math.round(playerFeeCents || 0)),
    managerEmail: (managerEmail || "").trim().toLowerCase() || null,
    paidCents: 0,
    ghlInvoiceId: ghlInvoiceId || null,
    updatedAt: new Date().toISOString(),
  };

  const { data: existing,error:readError } = await db
    .from("league_announcements")
    .select("id,message")
    .eq("league_id", leagueId)
    .eq("team_entry_id", entryId)
    .eq("title", "__TEAM_BILLING_CONFIG__")
    .maybeSingle();

  if (readError) return adminFailure(readError);
  if (existing) {
    const prior = JSON.parse(existing.message);
    payload.paidCents = prior.paidCents || 0;
    payload.ghlInvoiceId ||= prior.ghlInvoiceId || null;
    const {error}=await db
      .from("league_announcements")
      .update({ message: JSON.stringify(payload), updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if(error) return adminFailure(error);
  } else {
    const {error}=await db.from("league_announcements").insert({
      league_id: leagueId,
      team_entry_id: entryId,
      author_id: access.user.id,
      title: "__TEAM_BILLING_CONFIG__",
      message: JSON.stringify(payload),
      priority: "standard",
      is_pinned: false,
      expires_at: "2000-01-01T00:00:00.000Z",
    });
    if(error) return adminFailure(error);
  }

  revalidatePath(`/admin/league/${leagueId}`);
  return {
    success: true,
    message: `Saved billing settings for ${teamName}${ghlMessage}`,
  };
}

export async function updateRosterPlayerAction({
  leagueId,
  rosterMembershipId,
  playerId,
  teamEntryId,
  name,
  email,
  jersey,
  position,
  status,
}: {
  leagueId: string;
  rosterMembershipId: string;
  playerId: string;
  teamEntryId: string;
  name: string;
  email?: string;
  jersey?: number | null;
  position: string;
  status: "active" | "inactive";
}): Promise<AdminActionResult> {
  const access = await getAdminAccess();
  if (!access.user || !access.canAdministerLeague(leagueId)) {
    return { success: false, message: "Commissioner access is required." };
  }

  const cleanName = (name || "").trim();
  if (cleanName.length < 2) {
    return { success: false, message: "Player name must be at least 2 characters." };
  }

  const db = createServiceClient();

  const {data:member} = await db.from("roster_memberships").select("id").eq("league_id",leagueId).eq("team_entry_id",teamEntryId).eq("id",rosterMembershipId).eq("player_id",playerId).single();
  if (!member) return {success:false,message:"Check the roster assignment."};
  const { error: pErr } = await db
    .from("players")
    .update({ display_name: cleanName })
    .eq("id", playerId);
  if (pErr) return { success: false, message: pErr.message };

  const { error: rErr } = await db
    .from("roster_memberships")
    .update({
      jersey_number: jersey !== undefined && jersey !== null ? jersey : null,
      position: position || "F",
      status,
    })
    .eq("id", rosterMembershipId);
  if (rErr) return { success: false, message: rErr.message };

  const {error} = await db.from("roster_contacts").upsert({membership_id:rosterMembershipId,email:email?.trim().toLowerCase()||null});
  if (error) return adminFailure(error);
  revalidatePath(`/admin/league/${leagueId}`);
  return { success: true, message: `Updated ${cleanName} successfully.` };
}

export async function simulateWaiverAction(leagueId:string,seasonId:string,registration:string) {
  const access=await getAdminAccess();
  if(!access.canAdministerLeague(leagueId)) return "Commissioner access required.";
  const {error}=await access.supabase.rpc("simulate_waiver",{lid:leagueId,season:seasonId,registration});
  return error ? adminFailure(error).message : "Test waiver callback recorded.";
}
