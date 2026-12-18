"use server";

import { revalidatePath } from "next/cache";
import { getLeagueContext } from "@/lib/supabase/session";
import { generateBracketSchema, updateSeriesSchema } from "@/lib/playoffs-schema";

export interface ActionResult {
  success: boolean;
  message: string;
}

export async function generateBracketAction(
  _prevState: ActionResult | null,
  formData: FormData
): Promise<ActionResult> {
  const { supabase, canManage } = await getLeagueContext();
  if (!canManage) {
    return { success: false, message: "Commissioner access required to generate playoff brackets." };
  }

  const parse = generateBracketSchema.safeParse({
    divisionId: formData.get("divisionId"),
    name: formData.get("name"),
    format: formData.get("format"),
    teamCount: formData.get("teamCount"),
  });

  if (!parse.success) {
    return {
      success: false,
      message: parse.error.issues.map((i) => i.message).join(", ") || "Invalid bracket parameters.",
    };
  }

  const { divisionId, name, format, teamCount } = parse.data;

  const { error } = await supabase.rpc("generate_playoff_bracket", {
    target_division: divisionId,
    tournament_name: name,
    playoff_format: format,
    team_count: teamCount,
  });

  if (error) {
    return {
      success: false,
      message: error.message || "Failed to generate playoff bracket.",
    };
  }

  revalidatePath("/playoffs");
  revalidatePath("/standings");

  return {
    success: true,
    message: `Generated ${teamCount}-team playoff bracket: "${name}".`,
  };
}

export async function updateSeriesScoreAction(
  _prevState: ActionResult | null,
  formData: FormData
): Promise<ActionResult> {
  const { supabase, canManage } = await getLeagueContext();
  if (!canManage) {
    return { success: false, message: "Commissioner access required to update playoff series." };
  }

  const parse = updateSeriesSchema.safeParse({
    seriesId: formData.get("seriesId"),
    highWins: formData.get("highWins"),
    lowWins: formData.get("lowWins"),
    winnerEntryId: formData.get("winnerEntryId") || null,
  });

  if (!parse.success) {
    return {
      success: false,
      message: parse.error.issues.map((i) => i.message).join(", ") || "Invalid series scores.",
    };
  }

  const { seriesId, highWins, lowWins, winnerEntryId } = parse.data;

  const isCompleted = Boolean(winnerEntryId);
  const { error } = await supabase.rpc("save_playoff_series", {
    target_series: seriesId, high_wins:highWins, low_wins:lowWins, winner:winnerEntryId || null,
    review_reason: String(formData.get("reviewReason")||"").trim() || null,
  });
  if (error) {
    const messages:Record<string,string> = {
      COMMISSIONER_REVIEW_REQUIRED: "The next game has started. Review the correction and enter a reason.",
      REVIEW_GAME_SHEET_FIRST: "Correct and independently approve the game sheet before changing the winner.",
      REOPEN_DOWNSTREAM_RESULT: "The next series is complete. Review its result first.",
      INVALID_SERIES_SCORE: "Select the winner that matches the recorded wins.",
    };
    return {success:false,message:messages[error.message] || "Could not update this series. Check commissioner access."};
  }

  revalidatePath("/playoffs");
  revalidatePath("/standings");

  return {
    success: true,
    message: isCompleted ? "Series winner confirmed." : "Series score updated.",
  };
}

