import { testMode } from "./test-mode";
import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { createGhlInvoice } from "@/lib/ghl";
import { INTERNAL_EXPIRES_AT } from "@/lib/roster-invites";

export const TEAM_BILLING_CONFIG_TITLE = "__TEAM_BILLING_CONFIG__";
export const PLAYER_BILLING_META_TITLE = "__PLAYER_BILLING_META__";
export const GHL_INVOICE_RECORD_TITLE = "__GHL_INVOICE_RECORD__";

export interface GhlInvoiceRecord {
  id: string;
  invoiceId: string;
  invoiceUrl: string | null;
  leagueId: string;
  teamEntryId: string;
  teamName: string;
  recipientType: "team_manager" | "player";
  recipientEmail: string;
  recipientName: string;
  playerId: string | null;
  userId: string | null;
  amountCents: number;
  paidCents: number;
  status: "unpaid" | "paid";
  createdAt: string;
  paidAt: string | null;
}

export async function getTeamBillingConfig(entryId: string) {
  const db = createServiceClient();
  const { data } = await db
    .from("league_announcements")
    .select("id, message")
    .eq("team_entry_id", entryId)
    .eq("title", TEAM_BILLING_CONFIG_TITLE)
    .maybeSingle();

  if (!data?.message) return null;
  try {
    return JSON.parse(data.message);
  } catch {
    return null;
  }
}

export async function ensurePlayerGhlInvoice({
  leagueId,
  entryId,
  playerId,
  userId,
  playerEmail,
  playerName,
}: {
  leagueId: string;
  entryId: string;
  playerId: string;
  userId?: string | null;
  playerEmail?: string | null;
  playerName: string;
}): Promise<{ created: boolean; message: string; invoiceId?: string }> {
  if (await testMode(leagueId)) return {created:false,message:"Test mode. Live invoicing is off."};
  const cleanEmail = (playerEmail || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { created: false, message: "No player email provided for GHL invoice." };
  }

  const cfg = await getTeamBillingConfig(entryId);
  if (!cfg || cfg.paymentMethod !== "players") {
    return { created: false, message: "Team uses Team Manager Pays billing." };
  }

  const db = createServiceClient();
  const { count: rosterCount } = await db
    .from("roster_memberships")
    .select("id", { count: "exact", head: true })
    .eq("team_entry_id", entryId);

  const perPlayerCents =
    cfg.playerFeeCents && Number(cfg.playerFeeCents) > 0
      ? Number(cfg.playerFeeCents)
      : Math.round(Number(cfg.teamFeeCents || 0) / Math.max(1, rosterCount || 1));

  if (perPlayerCents <= 0) {
    return { created: false, message: "Player fee is $0.00; no GHL invoice required." };
  }

  // Avoid duplicate invoice for same player + team
  const { data: existingRows } = await db
    .from("league_announcements")
    .select("id, message")
    .eq("team_entry_id", entryId)
    .eq("title", GHL_INVOICE_RECORD_TITLE);

  const alreadyExists = (existingRows || []).some((row) => {
    try {
      const p = JSON.parse(row.message);
      return p.playerId === playerId || p.recipientEmail === cleanEmail;
    } catch {
      return false;
    }
  });

  if (alreadyExists) {
    return { created: false, message: "GHL invoice already exists for this player." };
  }

  const { data: teamEntry } = await db
    .from("team_entries")
    .select("id, teams(name)")
    .eq("id", entryId)
    .maybeSingle();
  const teamName = (teamEntry?.teams as any)?.name || "Team";

  const ghlRes = await createGhlInvoice({
    email: cleanEmail,
    contactName: playerName,
    title: `${teamName} — Player Registration Fee (${playerName})`,
    amountCents: perPlayerCents,
  });

  const recordPayload = {
    invoiceId: ghlRes.invoiceId || `pending-${Date.now()}`,
    invoiceUrl: ghlRes.invoiceUrl || null,
    leagueId,
    teamEntryId: entryId,
    teamName,
    recipientType: "player" as const,
    recipientEmail: cleanEmail,
    recipientName: playerName,
    playerId,
    userId: userId || null,
    amountCents: perPlayerCents,
    paidCents: 0,
    status: "unpaid" as const,
    createdAt: new Date().toISOString(),
    paidAt: null,
  };

  await db.from("league_announcements").insert({
    league_id: leagueId,
    team_entry_id: entryId,
    author_id: userId || null,
    title: GHL_INVOICE_RECORD_TITLE,
    message: JSON.stringify(recordPayload),
    priority: "standard",
    is_pinned: false,
    expires_at: INTERNAL_EXPIRES_AT,
  });

  return {
    created: ghlRes.success,
    invoiceId: ghlRes.invoiceId,
    message: ghlRes.message,
  };
}

export async function listUserGhlInvoices(userEmail?: string | null, userId?: string | null): Promise<GhlInvoiceRecord[]> {
  if (!userEmail && !userId) return [];
  const db = createServiceClient();
  const { data } = await db
    .from("league_announcements")
    .select("id, message")
    .eq("title", GHL_INVOICE_RECORD_TITLE)
    .order("created_at", { ascending: false });

  const cleanEmail = (userEmail || "").trim().toLowerCase();
  const results: GhlInvoiceRecord[] = [];

  for (const row of data || []) {
    try {
      const p = JSON.parse(row.message);
      if (
        (userId && p.userId === userId) ||
        (cleanEmail && p.recipientEmail === cleanEmail)
      ) {
        results.push({ id: row.id, ...p });
      }
    } catch {}
  }
  return results;
}

export async function recordGhlPaymentWebhook({
  invoiceId,
  contactEmail,
  amountPaidCents,
}: {
  invoiceId?: string | null;
  contactEmail?: string | null;
  amountPaidCents?: number | null;
}): Promise<{ updated: number; message: string }> {
  const db = createServiceClient();
  const cleanEmail = (contactEmail || "").trim().toLowerCase();

  const { data: invoiceRows } = await db
    .from("league_announcements")
    .select("id, league_id, team_entry_id, message")
    .eq("title", GHL_INVOICE_RECORD_TITLE);

  let updated = 0;
  for (const row of invoiceRows || []) {
    try {
      const rec = JSON.parse(row.message);
      const matchesId = invoiceId && rec.invoiceId === invoiceId;
      const matchesEmail = cleanEmail && rec.recipientEmail === cleanEmail && rec.status !== "paid";
      if ((!matchesId && !matchesEmail) || await testMode(row.league_id)) continue;

      const paidAmount = amountPaidCents && amountPaidCents > 0 ? amountPaidCents : rec.amountCents;
      const updatedRec = {
        ...rec,
        paidCents: paidAmount,
        status: "paid",
        paidAt: new Date().toISOString(),
      };

      await db
        .from("league_announcements")
        .update({ message: JSON.stringify(updatedRec), updated_at: new Date().toISOString() })
        .eq("id", row.id);
      updated++;

      // Sync to player meta or team billing config
      if (rec.recipientType === "player" && rec.playerId) {
        const { data: metaRow } = await db
          .from("league_announcements")
          .select("id, message")
          .eq("league_id", row.league_id)
          .eq("title", PLAYER_BILLING_META_TITLE)
          .ilike("message", `%${rec.playerId}%`)
          .maybeSingle();

        const metaPayload = metaRow
          ? { ...JSON.parse(metaRow.message), paidCents: paidAmount, updatedAt: new Date().toISOString() }
          : {
              playerId: rec.playerId,
              teamEntryId: row.team_entry_id,
              email: rec.recipientEmail,
              paidCents: paidAmount,
              updatedAt: new Date().toISOString(),
            };

        if (metaRow) {
          await db.from("league_announcements").update({ message: JSON.stringify(metaPayload) }).eq("id", metaRow.id);
        } else {
          await db.from("league_announcements").insert({
            league_id: row.league_id,
            team_entry_id: row.team_entry_id,
            title: PLAYER_BILLING_META_TITLE,
            message: JSON.stringify(metaPayload),
            priority: "standard",
            is_pinned: false,
            expires_at: INTERNAL_EXPIRES_AT,
          });
        }
      } else if (rec.recipientType === "team_manager" && row.team_entry_id) {
        const { data: cfgRow } = await db
          .from("league_announcements")
          .select("id, message")
          .eq("team_entry_id", row.team_entry_id)
          .eq("title", TEAM_BILLING_CONFIG_TITLE)
          .maybeSingle();

        if (cfgRow) {
          const cfg = JSON.parse(cfgRow.message);
          await db
            .from("league_announcements")
            .update({ message: JSON.stringify({ ...cfg, paidCents: paidAmount, updatedAt: new Date().toISOString() }) })
            .eq("id", cfgRow.id);
        }
      }
    } catch {}
  }

  return {
    updated,
    message: updated > 0 ? `Updated ${updated} GHL invoice record(s) to PAID.` : "No matching unpaid GHL invoice found.",
  };
}
