"use server";

import { revalidatePath } from "next/cache";
import { getLeagueContext } from "@/lib/supabase/session";

export interface SaveLineupState {
  status: "idle" | "success" | "error";
  message?: string;
}

export async function saveGameLineupAction(
  prevState: SaveLineupState,
  formData: FormData
): Promise<SaveLineupState> {
  const gameId = formData.get("gameId") as string;
  const teamEntryId = formData.get("teamEntryId") as string;
  const assignmentsRaw = formData.get("assignments") as string;

  if (!gameId || !teamEntryId || !assignmentsRaw) {
    return { status: "error", message: "Missing required lineup data" };
  }

  let assignments: any[];
  try {
    assignments = JSON.parse(assignmentsRaw);
  } catch {
    return { status: "error", message: "Invalid lineup format" };
  }

  const { supabase } = await getLeagueContext();

  const { data, error } = await supabase.rpc("save_game_lineup", {
    target_game: gameId,
    target_entry: teamEntryId,
    assignments,
  });

  if (error) {
    return {
      status: "error",
      message: ({
        THREE_APPEARANCES_REQUIRED: "Playoff players need three verified regular-season appearances.",
        FEES_OUTSTANDING: "A selected player has an outstanding fee.",
        REGISTRATION_OR_WAIVER_REQUIRED: "Check registration and the current waiver.",
        SUSPENDED: "A selected player is suspended for this game.",
        TEAM_ACCESS_REQUIRED: "Only this team's manager or the commissioner can edit its lineup.",
        GAME_RESULT_LOCKED: "Reopen the game sheet before changing the lineup.",
      } as Record<string,string>)[error.message] ?? "Check the players and lineup slots before retrying.",
    };
  }

  revalidatePath(`/schedule/${gameId}/lineup`);
  revalidatePath(`/schedule/${gameId}/live`);
  return { status: "success", message: `Lineup saved successfully (${data} players assigned)` };
}
