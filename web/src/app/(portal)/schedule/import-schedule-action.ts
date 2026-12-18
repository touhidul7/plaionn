"use server";

import { revalidatePath } from "next/cache";
import { adminFailure } from "@/lib/admin-errors";
import { z } from "zod";
import { getAdminAccess } from "@/lib/supabase/admin";
import { startInUtc } from "@/lib/schedule-schema";

export interface BulkImportItem {
  id?: string;
  stage?: "regular" | "playoffs";
  homeEntryId: string;
  awayEntryId: string;
  rinkId: string;
  localStart: string;
  duration: number;
  status: "scheduled" | "draft";
}

export interface BulkImportResult {
  success: boolean;
  importedCount: number;
  errors: string[];
}

export async function bulkImportScheduleAction({
  leagueId,
  games,
}: {
  leagueId: string;
  games: BulkImportItem[];
}): Promise<BulkImportResult> {
  const access = await getAdminAccess();
  if (!access.user || (!access.isPlatformAdmin && !access.canManageLeague(leagueId))) {
    return {
      success: false,
      importedCount: 0,
      errors: ["Commissioner or Super Admin access is required to import schedule fixtures."],
    };
  }

  const failed = (message:string) => ({success:false,importedCount:0,errors:[message]});
  const parsed = z.array(z.object({
    homeEntryId:z.uuid(),awayEntryId:z.uuid(),rinkId:z.uuid(),
    duration:z.number().int().min(15).max(360),localStart:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
    stage:z.enum(["regular","playoffs"]).default("regular"),status:z.enum(["scheduled","draft"]),
  })).min(1).max(1000).safeParse(games);
  if (!parsed.success) return failed("Check each fixture, date, time and duration.");
  const {data:rinks,error} = await access.supabase.from("rinks").select("id,venues(time_zone)")
    .eq("league_id",leagueId).in("id",[...new Set(games.map(g=>g.rinkId))]);
  if (error) return failed(adminFailure(error).message);
  const items = [];
  for (const game of parsed.data) {
    const venue = rinks?.find(r=>r.id===game.rinkId)?.venues;
    const zone = (Array.isArray(venue) ? venue[0] : venue)?.time_zone;
    if (!zone) return failed("Choose a rink with a time zone in this league.");
    try {
      items.push({...game,startsAt:startInUtc(game.localStart,zone)});
    } catch { return failed("Check the local date and time for game " + (items.length+1)); }
  }
  const result = await access.supabase.rpc("import_admin_games",{target_league:leagueId,items});
  if (result.error) return failed(adminFailure(result.error).message);
  revalidatePath("/schedule");
  revalidatePath("/admin/league/"+leagueId);
  return { success:true, importedCount:result.data, errors:[] };
}
