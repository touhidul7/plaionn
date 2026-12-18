import "server-only";
const messages: Record<string,string> = {
  THREE_APPEARANCES_REQUIRED:"Check that each playoff player has three verified regular-season appearances.",
  FEES_OUTSTANDING:"Check the outstanding balance before recording a play.",
  REGISTRATION_OR_WAIVER_REQUIRED:"Verify each player's current registration and waiver.",
  SUSPENDED:"A selected player is suspended for this game.",
  GAME_NOT_EDITABLE:"Choose a scheduled game without a pending or approved result.",
  GAME_RESULT_LOCKED:"Reopen the game before making corrections.",
  OVERTIME_REQUIRES_TIE:"Overtime requires a tied regulation score.",
  OVERTIME_COMPLETE:"The deciding goal has already been recorded.",
  INVALID_GAME_EVENT:"Check the selected period and time remaining.",
  PLAYER_NOT_ACTIVE_ON_TEAM:"Select an active player on this team.",
  PLAYER_NOT_ELIGIBLE:"Check the player's eligibility before scoring.",
  SEASON_SETTINGS_REQUIRED:"Save the season settings before scoring.",
  NUMBER_TAKEN:"That number is already assigned on this team.",
  RINK_CONFLICT: "The rink is booked at this time. Choose another rink or time.",
  TEAM_CONFLICT: "A team already plays at this time. Choose another time.",
  CONTACT_CONFLICT: "Check the email for this player and number.",
  REFERENCE_CONFLICT: "That payment reference has already been used. Check payment history.",
  INVALID_MATCHUP: "Choose two different teams in the same division.",
  INVALID_TEAM: "Choose a team in this league.",
  INVALID_DIVISION: "Choose a division in this league.",
};
export function adminFailure(error: {code:string;message:string}) {
  const ref = crypto.randomUUID().slice(0,8);
  console.error("Admin save",ref,error.code,error.message);
  const message = messages[error.message] ?? (error.code === "42501"
    ? "Check your league assignment and write permissions with the commissioner."
    : error.code === "23505" ? "Check for a duplicate record or number."
    : "Check the submitted details and retry. Contact support if this continues.");
  return {success:false, message: message + " Support reference " + ref};
}
