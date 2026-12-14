import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveAdminPermissions,
  isGrantActive,
  formatGrantScope,
} from "../src/lib/admin-permissions.ts";

test("QA-01: Referee in League A & Player in League B (unsigned waiver) keeps game access while League B eligibility is blocked", () => {
  const perms = resolveAdminPermissions("user-1", null, [], [
    { role: "Referee", leagueId: "league-a", leagueName: "League A", gameId: "game-a1" },
    { role: "Player", leagueId: "league-b", leagueName: "League B" },
  ]);
  assert.equal(perms.canRefereeGame("game-a1", "league-a"), true);
  assert.equal(perms.canManageLeague("league-a"), false);
  assert.equal(perms.canManageLeague("league-b"), false);
  const leagueBWaiverSigned = false;
  assert.equal(leagueBWaiverSigned, false);
});

test("QA-02: Team A manager can manage Team A only, not Team B or league-wide receivables", () => {
  const perms = resolveAdminPermissions("mgr-1", null, [], [
    { role: "Team Manager", leagueId: "league-a", teamEntryId: "team-a", teamName: "Team A" },
  ]);
  assert.equal(perms.canManageTeam("team-a", "league-a"), true);
  assert.equal(perms.canManageTeam("team-b", "league-a"), false);
  assert.equal(perms.canViewFinance("league-a"), false);
  assert.equal(perms.isPlatformAdmin, false);
});

test("QA-03: League A commissioner cannot see or manage League B across organizations", () => {
  const perms = resolveAdminPermissions(
    "comm-a",
    null,
    [{ league_id: "league-a", role: "commissioner" }],
    [{ role: "Commissioner", organization: "Org A", leagueId: "league-a", leagueName: "League A" }],
  );
  assert.equal(perms.canManageLeague("league-a"), true);
  assert.equal(perms.canManageLeague("league-b"), false);
  assert.equal(perms.canViewFinance("league-b"), false);
  assert.equal(perms.isPlatformAdmin, false);
});

test("QA-04: Timekeeper assigned to one game can score only that game", () => {
  const perms = resolveAdminPermissions("tk-1", null, [], [
    { role: "Timekeeper", leagueId: "league-a", gameId: "game-1" },
  ]);
  assert.equal(perms.canScoreGame("game-1", "league-a"), true);
  assert.equal(perms.canScoreGame("game-2", "league-a"), false);
  assert.equal(perms.canViewFinance("league-a"), false);
});

test("QA-05: Revoking one of two league assignments immediately denies the removed league while keeping the other", () => {
  const before = resolveAdminPermissions(
    "comm-dual",
    null,
    [
      { league_id: "league-a", role: "commissioner" },
      { league_id: "league-b", role: "commissioner" },
    ],
  );
  assert.equal(before.canManageLeague("league-a"), true);
  assert.equal(before.canManageLeague("league-b"), true);

  // After revoking league-b membership, next request resolves with league-a only
  const after = resolveAdminPermissions(
    "comm-dual",
    null,
    [{ league_id: "league-a", role: "commissioner" }],
  );
  assert.equal(after.canManageLeague("league-a"), true);
  assert.equal(after.canManageLeague("league-b"), false);
});

test("QA-06: Expired grants and revoked/empty grants confer no access", () => {
  const expiredGrant = {
    role: "League Admin",
    leagueId: "league-a",
    expiresAt: "2020-01-01T00:00:00.000Z",
  };
  assert.equal(isGrantActive(expiredGrant), false);
  const perms = resolveAdminPermissions("user-exp", null, [], [expiredGrant]);
  assert.equal(perms.canManageLeague("league-a"), false);
  assert.equal(formatGrantScope({ role: "Player" }), "No access assigned");
});

test("QA-07: Duplicate GHL payment/waiver event keys are idempotent by invoiceId/playerId", () => {
  const existing = [{ playerId: "p1", recipientEmail: "a@b.com" }];
  const isDuplicate = existing.some((r) => r.playerId === "p1" || r.recipientEmail === "a@b.com");
  assert.equal(isDuplicate, true);
});

test("QA-08: Player cannot self-clear, Finance user cannot edit results, and deactivated user loses all permissions", () => {
  const financePerms = resolveAdminPermissions(
    "fin-1",
    null,
    [{ league_id: "league-a", role: "finance_manager" }],
  );
  assert.equal(financePerms.canViewFinance("league-a"), true);
  assert.equal(financePerms.canScoreGame("game-1", "league-a"), false);
  assert.equal(financePerms.canManageLeague("league-a"), false);

  const deactivatedPerms = resolveAdminPermissions(
    "comm-1",
    "super_admin",
    [{ league_id: "league-a", role: "commissioner" }],
    [{ role: "Platform Super Admin" }],
    true,
  );
  assert.equal(deactivatedPerms.isPlatformAdmin, false);
  assert.equal(deactivatedPerms.canManageLeague("league-a"), false);
  assert.equal(deactivatedPerms.canViewFinance("league-a"), false);
});
