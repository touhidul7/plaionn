export const CANONICAL_ROLES = [
  "Platform Super Admin",
  "Organization Admin",
  "Commissioner",
  "League Admin",
  "Team Manager",
  "Referee",
  "Timekeeper",
  "Finance Manager",
  "Player",
] as const;

export type CanonicalRole = (typeof CANONICAL_ROLES)[number];

export interface UserRoleGrant {
  role: CanonicalRole;
  organization?: string | null;
  leagueId?: string | null;
  leagueName?: string | null;
  teamEntryId?: string | null;
  teamName?: string | null;
  gameId?: string | null;
  gameLabel?: string | null;
  expiresAt?: string | null;
}

export const ROLE_COLORS: Record<CanonicalRole, string> = {
  "Platform Super Admin": "#ef4444",
  "Organization Admin": "#f97316",
  Commissioner: "#c7f450",
  "League Admin": "#10b981",
  "Team Manager": "#3b82f6",
  Referee: "#eab308",
  Timekeeper: "#06b6d4",
  "Finance Manager": "#ec4899",
  Player: "#8b5cf6",
};

export const ROLE_DESCRIPTIONS: Record<CanonicalRole, string> = {
  "Platform Super Admin": "Platform-wide administration across all organizations and leagues.",
  "Organization Admin": "Manage leagues, staff, and reporting within assigned organization only.",
  Commissioner: "Full control of assigned league: seasons, divisions, teams, rosters, officials, finance, and settings.",
  "League Admin": "Scoped administrative duties for assigned league modules only.",
  "Team Manager": "Manage own team roster, player invitations, and team balances.",
  Referee: "Access assigned games and submit incident reports.",
  Timekeeper: "Access assigned game sheets, check-in eligibility, and live scoring.",
  "Finance Manager": "Scoped financial records, invoices, and payments without roster or scoring edits.",
  Player: "Personal information, registrations, payments, and waivers.",
};

export function normalizeRoleLabel(raw?: string | null): CanonicalRole {
  const val = (raw || "").trim().toLowerCase();
  if (val === "super admin" || val === "super_admin" || val === "platform super admin") {
    return "Platform Super Admin";
  }
  if (val === "organization admin" || val === "org_admin") return "Organization Admin";
  if (val === "commissioner") return "Commissioner";
  if (val === "regular admin" || val === "league admin" || val === "league_admin") return "League Admin";
  if (val === "team manager" || val === "team admin / manager" || val === "team_manager") return "Team Manager";
  if (val === "referee") return "Referee";
  if (val === "scorekeeper" || val === "rink timekeeper" || val === "timekeeper") return "Timekeeper";
  if (val === "finance manager" || val === "finance_manager") return "Finance Manager";
  return "Player";
}

export function isGrantActive(grant: UserRoleGrant, nowMs = Date.now()): boolean {
  if (!grant.expiresAt) return true;
  const t = Date.parse(grant.expiresAt);
  return Number.isNaN(t) ? true : t > nowMs;
}

export function formatGrantScope(grant: UserRoleGrant): string {
  if (grant.role === "Platform Super Admin") return "Global Platform";
  const parts = [
    grant.organization,
    grant.leagueName,
    grant.teamName,
    grant.gameLabel || grant.gameId,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "No access assigned";
}

export function resolveAdminPermissions(
  userId: string | null,
  platformRole: string | null,
  memberships: { league_id: string; role: string }[],
  grants: UserRoleGrant[] = [],
  isDeactivated = false,
) {
  if (!userId || isDeactivated) {
    return {
      isDeactivated,
      isPlatformAdmin: false,
      leagueIds: new Set<string>(),
      commissionerLeagueIds: new Set<string>(),
      leagueAdminLeagueIds: new Set<string>(),
      teamEntryIds: new Set<string>(),
      financeLeagueIds: new Set<string>(),
      refereeGameIds: new Set<string>(),
      timekeeperGameIds: new Set<string>(),
      activeGrants: [] as UserRoleGrant[],
      canManageLeague: () => false,
      canAdministerLeague: () => false,
      canManageTeam: () => false,
      canViewFinance: () => false,
      canScoreGame: () => false,
      canRefereeGame: () => false,
    };
  }

  const activeGrants = grants.filter((g) => isGrantActive(g));
  const hasSuperGrant = activeGrants.some((g) => g.role === "Platform Super Admin");
  const isPlatformAdmin =
    ["super_admin", "admin"].includes(platformRole ?? "") || hasSuperGrant;

  const commissionerLeagueIds = new Set<string>(
    memberships.filter((m) => m.role === "commissioner").map((m) => m.league_id),
  );
  const leagueAdminLeagueIds = new Set<string>(
    memberships.filter((m) => m.role === "league_admin").map((m) => m.league_id),
  );
  const financeLeagueIds = new Set<string>(
    memberships.filter((m) => m.role === "finance_manager").map((m) => m.league_id),
  );
  const teamEntryIds = new Set<string>();
  const refereeGameIds = new Set<string>();
  const timekeeperGameIds = new Set<string>();

  for (const g of activeGrants) {
    if (g.role === "Commissioner" && g.leagueId) commissionerLeagueIds.add(g.leagueId);
    if (g.role === "League Admin" && g.leagueId) leagueAdminLeagueIds.add(g.leagueId);
    if (g.role === "Finance Manager" && g.leagueId) financeLeagueIds.add(g.leagueId);
    if (g.role === "Team Manager" && g.teamEntryId) teamEntryIds.add(g.teamEntryId);
    if (g.role === "Referee" && g.gameId) refereeGameIds.add(g.gameId);
    if (g.role === "Timekeeper" && g.gameId) timekeeperGameIds.add(g.gameId);
  }

  const leagueIds = new Set<string>([
    ...commissionerLeagueIds,
    ...leagueAdminLeagueIds,
  ]);

  return {
    isDeactivated: false,
    isPlatformAdmin,
    leagueIds,
    commissionerLeagueIds,
    leagueAdminLeagueIds,
    teamEntryIds,
    financeLeagueIds,
    refereeGameIds,
    timekeeperGameIds,
    activeGrants,
    canManageLeague: (id: string) => isPlatformAdmin || commissionerLeagueIds.has(id) || leagueAdminLeagueIds.has(id),
    canAdministerLeague: (id: string) => isPlatformAdmin || commissionerLeagueIds.has(id),
    canManageTeam: (entryId: string, leagueId?: string) =>
      isPlatformAdmin ||
      (leagueId ? commissionerLeagueIds.has(leagueId) || leagueAdminLeagueIds.has(leagueId) : false) ||
      teamEntryIds.has(entryId),
    canViewFinance: (leagueId: string) =>
      isPlatformAdmin || commissionerLeagueIds.has(leagueId) || financeLeagueIds.has(leagueId),
    canScoreGame: (gameId: string, leagueId?: string) =>
      isPlatformAdmin ||
      (leagueId ? commissionerLeagueIds.has(leagueId) : false) ||
      timekeeperGameIds.has(gameId),
    canRefereeGame: (gameId: string, leagueId?: string) =>
      isPlatformAdmin ||
      (leagueId ? commissionerLeagueIds.has(leagueId) : false) ||
      refereeGameIds.has(gameId),
  };
}
