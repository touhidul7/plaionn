import "server-only";
import { createServiceClient } from "./supabase/admin";

export async function testMode(leagueId:string) {
  const {data,error} = await createServiceClient().from("leagues").select("sandbox").eq("id",leagueId).single();
  if (error || typeof data?.sandbox !== "boolean") throw new Error("League mode unavailable");
  return data.sandbox as boolean;
}

export async function captureInvite(leagueId:string,recipient:string,subject:string) {
  if (!await testMode(leagueId)) return false;
  const {error} = await createServiceClient().from("sandbox_inbox").insert({league_id:leagueId,recipient,subject});
  if (error) throw new Error("Test inbox unavailable");
  return true;
}
