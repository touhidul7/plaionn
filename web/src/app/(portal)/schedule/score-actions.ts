"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {gameEventSchema,voidGameEventSchema} from "@/lib/game-event-schema";
import {getLeagueContext} from "@/lib/supabase/session";

export type ScoreState={error:boolean;message:string};

export async function addGameEvent(_previous:ScoreState,form:FormData):Promise<ScoreState>{
 const parsed=gameEventSchema.safeParse(Object.fromEntries(form));
 if(!parsed.success) return {error:true,message:parsed.error.issues[0]?.message??"Check the game event details."};
 const {supabase}=await getLeagueContext();
 const value=parsed.data;
 const {error}=await supabase.rpc("add_game_event",{
  target_game:value.game_id,client_event:value.client_event_id,event_type:value.event_kind,
  target_entry:value.team_entry_id,target_period:value.period,clock_remaining:value.clock_remaining,
  target_player:value.player_id,assist_one:value.assist_one_id,assist_two:value.assist_two_id,
  penalty_duration:value.penalty_minutes,
 });
 if(error){
  const messages:Record<string,string>={
   OVERTIME_COMPLETE:"The deciding goal has already been recorded.",
   OVERTIME_REQUIRES_TIE:"Overtime requires a tied regulation score.",
   GAME_RESULT_LOCKED:"This result is locked for review or approved.",
   INVALID_GAME_EVENT:"That period or clock time is outside this season’s game format.",
   INVALID_GAME_TEAM:"Select one of the teams playing this game.",
   PLAYER_NOT_ACTIVE_ON_TEAM:"The selected player is not active on that team’s roster.",
   INVALID_ASSIST:"Assists must be different active players on the scoring team.",
   INVALID_PENALTY:"Select a valid penalty duration and leave assists blank.",
   EVENT_IDEMPOTENCY_CONFLICT:"This event retry does not match the previously saved event.",
   SEASON_SETTINGS_REQUIRED:"Save season settings before scoring this game.",
  };
  return {error:true,message:messages[error.message]??"The event could not be saved. Check the game assignment and retry."};
 }
 const path="/schedule/"+value.game_id+"/scorekeeping";
 revalidatePath(path);
 revalidatePath("/schedule/"+value.game_id+"/live");
 revalidatePath("/schedule");
 redirect(path+"?saved=1");
}

export async function voidGameEvent(_previous:ScoreState,form:FormData):Promise<ScoreState>{
 const parsed=voidGameEventSchema.safeParse(Object.fromEntries(form));
 if(!parsed.success) return {error:true,message:"Enter a reason of 3–500 characters."};
 const {supabase}=await getLeagueContext();
 const {error}=await supabase.rpc("void_game_event",{target_event:parsed.data.event_id,change_reason:parsed.data.reason});
 if(error){
  const messages:Record<string,string>={VOID_REASON_REQUIRED:"Enter a reason for correcting this event.",GAME_NOT_EDITABLE:"This game is no longer open for corrections."};
  return {error:true,message:messages[error.message]??"Only an assigned referee or league commissioner can void an event."};
 }
 revalidatePath("/schedule");
 revalidatePath("/schedule/"+parsed.data.game_id+"/scorekeeping");
 return {error:false,message:"Event voided. Its original record remains in the audit history."};
}

export async function submitQueuedEventAction(event: {
  game_id: string;
  client_event_id: string;
  event_kind: string;
  team_entry_id: string;
  period: string;
  clock_remaining: string;
  player_id: string;
  assist_one_id: string;
  assist_two_id: string;
  penalty_minutes: string;
}): Promise<ScoreState> {
  const form = new FormData();
  form.set("game_id", event.game_id);
  form.set("client_event_id", event.client_event_id);
  form.set("event_kind", event.event_kind);
  form.set("team_entry_id", event.team_entry_id);
  form.set("period", event.period);
  form.set("clock_remaining", event.clock_remaining);
  form.set("player_id", event.player_id);
  form.set("assist_one_id", event.assist_one_id || "");
  form.set("assist_two_id", event.assist_two_id || "");
  form.set("penalty_minutes", event.penalty_minutes || "");

  const parsed = gameEventSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return { error: true, message: parsed.error.issues[0]?.message ?? "Invalid event details." };
  }

  const { supabase } = await getLeagueContext();
  const value = parsed.data;
  const { error } = await supabase.rpc("add_game_event", {
    target_game: value.game_id,
    client_event: value.client_event_id,
    event_type: value.event_kind,
    target_entry: value.team_entry_id,
    target_period: value.period,
    clock_remaining: value.clock_remaining,
    target_player: value.player_id,
    assist_one: value.assist_one_id,
    assist_two: value.assist_two_id,
    penalty_duration: value.penalty_minutes,
  });

  if (error) {
    return { error: true, message: error.message ?? "The event could not be saved." };
  }

  revalidatePath("/schedule/" + value.game_id + "/scorekeeping");
  return { error: false, message: "Synced successfully" };
}

export async function verifyAppearance(_previous:ScoreState,form:FormData):Promise<ScoreState>{
  const {supabase}=await getLeagueContext();
  const gameId=String(form.get("game_id")||"");
  const {error}=await supabase.rpc("verify_game_appearance",{
    target_game:gameId, target_entry:form.get("entry_id"), target_player:form.get("player_id"),
  });
  if(error) {
    const reasons:Record<string,string>={
      SUSPENDED:"This player is suspended for this game.",
      THREE_APPEARANCES_REQUIRED:"Three verified regular-season appearances are required.",
      FEES_OUTSTANDING:"Check the outstanding balance.",
      REGISTRATION_OR_WAIVER_REQUIRED:"Verify the registration and current waiver.",
    };
    return {error:true,message:reasons[error.message] ?? "Check the game, player and your assignment."};
  }
  revalidatePath("/schedule/"+gameId+"/scorekeeping");
  return {error:false,message:"Appearance verified."};
}
