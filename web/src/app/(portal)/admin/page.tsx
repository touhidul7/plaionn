import { getAdminAccess, listAdminLeagues } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { CentralAdminShell } from "@/components/central-admin-shell";

export const dynamic = "force-dynamic";

export default async function AdminManagementPage() {
  const access = await getAdminAccess();
  if (!access.user) redirect("/login");
  const visibleLeagues = await listAdminLeagues(access);
  const isLeagueAdminOnly = !access.isPlatformAdmin;
  const showUserSettings = access.isPlatformAdmin;

  const roleDefinitions = [
    {
      role: "Platform Super Admin",
      scope: "Global Platform",
      permissions: "Platform-wide administration across all organizations, leagues, domain routing, and server settings.",
      color: "#ef4444",
    },
    {
      role: "Organization Admin",
      scope: "Assigned Organization",
      permissions: "Manage leagues, staff, and reporting within the assigned organization only.",
      color: "#f97316",
    },
    {
      role: "Commissioner",
      scope: "Assigned League",
      permissions: "Full control of assigned league: seasons, divisions, teams, rosters, officials, finance, and settings.",
      color: "#c7f450",
    },
    {
      role: "League Admin",
      scope: "Delegated League Modules",
      permissions: "Scoped administrative duties for delegated league modules only.",
      color: "#10b981",
    },
    {
      role: "Team Manager",
      scope: "Assigned Team",
      permissions: "Manage own team roster, player invitations, and team balances.",
      color: "#3b82f6",
    },
    {
      role: "Finance Manager",
      scope: "Scoped Financial Records",
      permissions: "Scoped financial records, invoices, and payments without roster or scoring edits.",
      color: "#ec4899",
    },
    {
      role: "Timekeeper",
      scope: "Assigned Games",
      permissions: "Access assigned game sheets, check-in eligibility, and live scoring.",
      color: "#06b6d4",
    },
    {
      role: "Referee",
      scope: "Assigned Games",
      permissions: "Access assigned games and submit incident reports.",
      color: "#eab308",
    },
    {
      role: "Player",
      scope: "Individual",
      permissions: "Personal information, registrations, payments, and waivers.",
      color: "#8b5cf6",
    },
  ];

  return (
    <CentralAdminShell
      initialLeagues={visibleLeagues}
      isLeagueAdminOnly={isLeagueAdminOnly}
      showUserSettings={showUserSettings}
      roleDefinitions={roleDefinitions}
    />
  );
}
