"use client";
import {ReopenGameResultForm, ReviewGameResultForm, SubmitGameResultForm} from "@/components/scorekeeping-forms";
import {cad,previewRoster} from "@/lib/admin-import";
import {ArenaForm,PaymentHistory,type Receipt} from "./league-controls";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ScheduleImporter } from "@/components/schedule-importer";
import { SeasonSettingsForm } from "@/components/season-settings-form";
import { TheScoreClipsCarousel } from "@/components/thescore-clips";
import {
  simulateWaiverAction,
  addStaffMemberAction,
  removeStaffMemberAction,
  saveLeagueDomainAction,
  createSeasonAction,
  updateSeasonAction,
  createDivisionAction,
  updateDivisionAction,
  createTeamAction,
  updateTeamAction,
  createRosterPlayerAction,
  startLeagueGameAction,
  recordGamePlayEventAction,
  bulkImportTeamsAndRostersAction,
  saveLeagueBrandingAction,
  createGameAction,
  saveTeamBillingConfigAction,
  updateRosterPlayerAction,
} from "@/app/(portal)/admin/league/[leagueId]/admin-actions";

export interface LeagueAdminData {
  schedulerOnly:boolean;
  sandbox:boolean;
  primaryHost:string;
  verified:boolean;
  fallbackHost:string;
  commissioner:string;
  platformAccess:boolean;
  staffError:boolean;
  rinkError:boolean;
  receipts:Receipt[];
  inbox:{subject:string;recipient:string;created_at:string}[];
  league: {
    id: string;
    name: string;
    season?: string;
    teams?: number;
  };
  allLeagues?: { id: string; name: string }[];
  seasons: { id: string; name: string }[];
  divisions: { id: string; name: string; season_name: string; season_id: string }[];
  teams: {
    id: string;
    entry_id: string;
    name: string;
    division_name: string;
    division_id:string;
    season_name: string;
    paymentMethod?: "team_manager" | "players";
    teamFeeCents?: number;
    playerFeeCents?: number;
    managerEmail?: string;
    paidCents?: number;
    ghlInvoiceId?: string | null;
  }[];
  rosterPlayers?: {
    id: string;
    playerId: string;
    playerName: string;
    email?: string;
    teamEntryId: string;
    teamName: string;
    jerseyNumber?: number | null;
    position: string;
    status: string;
    paidCents?: number;
  }[];
  games: {
    id: string;
    starts_at: string;
    zone?:string;
    stage?:string;
    periodCount?:number;
    periodMinutes?:number;
    correction?:boolean;
    shootout?:{home:number;away:number}|null;
    canReview?:boolean;
    homeSaves?:number;
    awaySaves?:number;
    status: string;
    home_entry_id?: string;
    away_entry_id?: string;
    home_name: string;
    away_name: string;
    home_score?: number;
    away_score?: number;
    rink_name: string;
  }[];
  gameEvents?: any[];
  venues: any[];
  rinks: any[];
  staff: { user_id: string; email: string; role: string }[];
  registrations: { id: string; seasonId:string; playerName: string; position: string; status: string; createdAt: string }[];
  rosterCount: number;
  overridesCount: number;
  settings?: any;
  initialThemeColor?: string | null;
  initialCustomDomain?: string | null;
}

interface LeagueAdminShellProps {
  data: LeagueAdminData;
  initialTab?: string;
  children?: React.ReactNode;
}

const BRAND_COLOR_PRESETS = [
  { name: "Neon Lime (Default)", hex: "#c7f450" },
  { name: "Wave Blue", hex: "#0284c7" },
  { name: "theScore Blue", hex: "#3b82f6" },
  { name: "Vibrant Orange", hex: "#ea580c" },
  { name: "Crimson Red", hex: "#ef4444" },
  { name: "Ice Cyan", hex: "#06b6d4" },
  { name: "Emerald Gold", hex: "#10b981" },
  { name: "Deep Purple", hex: "#8b5cf6" },
];

export function LeagueAdminShell({ data, initialTab = "overview", children }: LeagueAdminShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(()=>{
    const viewport=window.visualViewport;
    function fitForm(){
      const modal=document.querySelector<HTMLElement>(".admin-light [data-modal]");
      if(modal && viewport){
        modal.style.height=viewport.height+"px";
        modal.style.top=viewport.offsetTop+"px";
        modal.style.setProperty("--visible-height",viewport.height+"px");
      }
    }
    viewport?.addEventListener("resize",fitForm);
    return ()=>viewport?.removeEventListener("resize",fitForm);
  },[]);

  // Instant client-side tab state so buttons never feel static or lag
  const [requestedTab, setActiveTab] = useState<string>(searchParams.get("tab") || initialTab);

  const activeTab=data.schedulerOnly ? "schedule" : requestedTab;
  useEffect(() => {
    const tabFromUrl = searchParams.get("tab");
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [searchParams]);

  const setTab = (key: string) => {
    setActiveTab(key);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", `/admin/league/${league.id}?tab=${key}`);
    }
  };

  const {
    league,
    allLeagues = [],
    seasons,
    divisions,
    teams,
    rosterPlayers = [],
    games,
    gameEvents = [],
    venues,
    rinks,
    staff,
    registrations,
    rosterCount,
    overridesCount,
    settings,
  } = data;

  // Filter states
  const [selectedDivisionFilter, setSelectedDivisionFilter] = useState<string>("all");
  const [divisionSeasonFilter, setDivisionSeasonFilter] = useState<string>("all");
  const [rosterSeasonFilter, setRosterSeasonFilter] = useState<string>("all");
  const [rosterDivisionFilter, setRosterDivisionFilter] = useState<string>("all");
  const [rosterTeamFilter, setRosterTeamFilter] = useState<string>("all");
  const [rosterStatusFilter, setRosterStatusFilter] = useState<string>("all");

  const [scheduleSeasonFilter, setScheduleSeasonFilter] = useState<string>("all");
  const [scheduleDivisionFilter, setScheduleDivisionFilter] = useState<string>("all");
  const [scheduleTeamFilter, setScheduleTeamFilter] = useState<string>("all");

  const defaultDivision = divisions.find(d=>d.id===selectedDivisionFilter)?.id || divisions[0]?.id || "";
  // Modal states
  const [showAddTeamModal, setShowAddTeamModal] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");
  const [chosenNewTeamDivisionId, setNewTeamDivisionId] = useState(divisions[0]?.id || "");
  const [teamActionPending, setTeamActionPending] = useState(false);
  const [teamActionMsg, setTeamActionMsg] = useState<string | null>(null);

  const [editTeamModal, setEditTeamModal] = useState<{
    entryId: string;
    teamId: string;
    name: string;
    divisionId: string;
    paymentMethod: "team_manager" | "players";
    teamFeeDollars: string;
    playerFeeDollars: string;
    managerEmail: string;

    createGhlInvoiceNow: boolean;
  } | null>(null);

  const [editPlayerModal, setEditPlayerModal] = useState<{
    rosterMembershipId: string;
    playerId: string;
    teamEntryId: string;
    name: string;
    email: string;
    jersey: string;
    position: string;
    status: "active" | "inactive";

  } | null>(null);

  const [showAddSeasonModal, setShowAddSeasonModal] = useState(false);
  const [newSeasonName, setNewSeasonName] = useState("");
  const [seasonActionPending, setSeasonActionPending] = useState(false);
  const [seasonActionMsg, setSeasonActionMsg] = useState<string | null>(null);

  const [editingSeason, setEditingSeason] = useState<{ id: string; name: string } | null>(null);
  const [editingDivision, setEditingDivision] = useState<{ id: string; name: string; season_id: string } | null>(null);

  const [showAddDivisionModal, setShowAddDivisionModal] = useState(false);
  const [newDivisionName, setNewDivisionName] = useState("");
  const [newDivisionSeasonId, setNewDivisionSeasonId] = useState(seasons[0]?.id || "");
  const [divisionActionPending, setDivisionActionPending] = useState(false);
  const [divisionActionMsg, setDivisionActionMsg] = useState<string | null>(null);

  const [showAddPlayerModal, setShowAddPlayerModal] = useState(false);
  const [newPlayerName, setNewPlayerName] = useState("");
  const [newPlayerEmail, setNewPlayerEmail] = useState("");
  const [chosenNewPlayerTeamEntryId, setNewPlayerTeamEntryId] = useState(teams[0]?.entry_id || "");
  const [newPlayerJersey, setNewPlayerJersey] = useState<string>("");
  const [newPlayerPosition, setNewPlayerPosition] = useState<string>("F");
  const [newPlayerStatus, setNewPlayerStatus] = useState<string>("active");
  const [playerActionPending, setPlayerActionPending] = useState(false);
  const [playerActionMsg, setPlayerActionMsg] = useState<string | null>(null);

  // Bulk Team & Roster Importer Modal State per Mark meeting
  const [showBulkRosterModal, setShowBulkRosterModal] = useState(false);
  const [chosenBulkRosterDivisionId, setBulkRosterDivisionId] = useState(divisions[0]?.id || "");
  const [bulkRosterCsv, setBulkRosterCsv] = useState("");
  const [bulkRosterPending, setBulkRosterPending] = useState(false);
  const [bulkRosterMsg, setBulkRosterMsg] = useState<{ success: boolean; text: string } | null>(null);

  const [showAddGameModal, setShowAddGameModal] = useState(false);
  const [chosenGameHomeEntry, setGameHomeEntry] = useState(teams[0]?.entry_id || "");
  const [chosenGameAwayEntry, setGameAwayEntry] = useState(teams[1]?.entry_id || teams[0]?.entry_id || "");
  const [gameStartsAt, setGameStartsAt] = useState("");
  const [chosenGameRinkId, setGameRinkId] = useState(rinks[0]?.id || "");
  const [gameActionPending, setGameActionPending] = useState(false);
  const [gameActionMsg, setGameActionMsg] = useState<string | null>(null);

  const newTeamDivisionId = divisions.some(d=>d.id===chosenNewTeamDivisionId) ? chosenNewTeamDivisionId : defaultDivision;
  const bulkRosterDivisionId = divisions.some(d=>d.id===chosenBulkRosterDivisionId) ? chosenBulkRosterDivisionId : defaultDivision;
  const [waiverMessage,setWaiverMessage]=useState("");
  const preview = previewRoster(bulkRosterCsv);
  const newPlayerTeamEntryId = teams.find(t=>t.entry_id===chosenNewPlayerTeamEntryId)?.entry_id || teams[0]?.entry_id || "";
  const gameHomeEntry = teams.find(t=>t.entry_id===chosenGameHomeEntry)?.entry_id || teams[0]?.entry_id || "";
  const gameAwayEntry = teams.find(t=>t.entry_id===chosenGameAwayEntry)?.entry_id || teams[1]?.entry_id || "";
  const gameRinkId = rinks.find(r=>r.id===chosenGameRinkId)?.id || rinks[0]?.id || "";
  const gameVenue = venues.find(v=>v.id===rinks.find(r=>r.id===gameRinkId)?.venue_id);
  const home = teams.find(t=>t.entry_id===gameHomeEntry);
  const away = teams.find(t=>t.entry_id===gameAwayEntry);
  const [duration,setDuration]=useState(60);
  const [stage,setStage]=useState<"regular"|"playoffs">("regular");
  // Embedded Game centre Console State
  const [selectedGameId, setSelectedGameId] = useState<string>(games[0]?.id || "");
  const [gameStatusPending, setGameStatusPending] = useState(false);
  const [gameStatusMsg, setGameStatusMsg] = useState<string | null>(null);
  const [eventKey, setEventKey] = useState("");

  // Popup Modal for Recording Events/Plays per Video 2 & Mark Meeting (Isolated Goalie & Skater data)
  const [showRecordPlayModal, setShowRecordPlayModal] = useState(false);
  const [recordEventType, setRecordEventType] = useState<"goal" | "penalty">("goal");
  const [recordEventTeamEntryId, setRecordEventTeamEntryId] = useState<string>("");
  const [recordEventPlayerId, setRecordEventPlayerId] = useState<string>("");
  const [recordAssistOneId, setRecordAssistOneId] = useState<string>("");
  const [recordAssistTwoId, setRecordAssistTwoId] = useState<string>("");
  const [recordPenaltyMinutes, setRecordPenaltyMinutes] = useState<number>(2);

  const [recordEventPeriod, setRecordEventPeriod] = useState<number>(1);
  const [recordEventPending, setRecordEventPending] = useState(false);
  const [recordEventMsg, setRecordEventMsg] = useState<string | null>(null);

  // Staff form state
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState("commissioner");
  const [isStaffPending, setIsStaffPending] = useState(false);
  const [staffMsg, setStaffMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Domain form state
  const [domainInput, setDomainInput] = useState(
    data.initialCustomDomain || ""
  );
  const [isDomainPending, setIsDomainPending] = useState(false);
  const [domainMsg, setDomainMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Branding color state (persisted in DB and cached in localStorage)
  const initialColor = data.initialThemeColor || (settings?.currency?.startsWith("#") ? settings.currency : null) || "#c7f450";
  const [primaryColor, setPrimaryColor] = useState(initialColor);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isBrandingPending, setIsBrandingPending] = useState(false);
  const [brandingMsg, setBrandingMsg] = useState<string | null>(null);

  useEffect(() => {
    if (data.initialThemeColor) {
      setPrimaryColor(data.initialThemeColor);
      if (typeof window !== "undefined") {
        localStorage.setItem(`plaionn_theme_${league.id}`, data.initialThemeColor);
        document.documentElement.style.setProperty("--lime", data.initialThemeColor);
      }
    } else if (typeof window !== "undefined") {
      const cached = localStorage.getItem(`plaionn_theme_${league.id}`);
      if (cached) {
        setPrimaryColor(cached);
        document.documentElement.style.setProperty("--lime", cached);
      }
    }
  }, [data.initialThemeColor, league.id]);

  const entriesForSchedule = teams.map((t) => ({
    id: t.entry_id,
    team_id: t.id,
    division_id: t.division_id,
    label: `${t.name} (${t.division_name})`,
  }));

  const mainNavTabs = [
    { key: "overview", label: "Overview" },
    { key: "seasons", label: "Seasons & divisions" },
    { key: "teams", label: "Teams" },
    { key: "rosters", label: "Players" },
    { key: "schedule", label: "Schedule" },
    { key: "gamecentre", label: "Game centre" },
  ].filter(item=>!data.schedulerOnly || item.key==="schedule");

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffEmail.trim()) return;
    setIsStaffPending(true);
    setStaffMsg(null);
    const res = await addStaffMemberAction({
      leagueId: league.id,
      email: staffEmail.trim(),
      role: staffRole,
    });
    setIsStaffPending(false);
    if (res.success) {
      setStaffEmail("");
      setStaffMsg({ type: "success", text: res.message });
    } else {
      setStaffMsg({ type: "error", text: res.message });
    }
  };

  const handleRemoveStaff = async (userId: string, role: string) => {
    setIsStaffPending(true);
    setStaffMsg(null);
    const res = await removeStaffMemberAction({ leagueId: league.id, userId, role });
    setIsStaffPending(false);
    if (res.success) {
      setStaffMsg({ type: "success", text: res.message });
    } else {
      setStaffMsg({ type: "error", text: res.message });
    }
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsDomainPending(true);
    setDomainMsg(null);
    const res = await saveLeagueDomainAction({ leagueId: league.id, domain: domainInput });
    setIsDomainPending(false);
    if (res.success) {
      setDomainMsg({ type: "success", text: res.message });
    } else {
      setDomainMsg({ type: "error", text: res.message });
    }
  };

  const handleSaveBranding = async (colorHex: string) => {
    setPrimaryColor(colorHex);
    if (typeof window !== "undefined") {
      localStorage.setItem(`plaionn_theme_${league.id}`, colorHex);
      document.documentElement.style.setProperty("--lime", colorHex);
    }
    setIsBrandingPending(true);
    setBrandingMsg(null);
    const res = await saveLeagueBrandingAction({ leagueId: league.id, primaryColor: colorHex });
    setIsBrandingPending(false);
    setBrandingMsg(res.message);
    if (res.success) {
      router.refresh();
    }
  };

  const handleCreateSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeasonName.trim()) return;
    setSeasonActionPending(true);
    setSeasonActionMsg(null);
    const res = await createSeasonAction({ leagueId: league.id, name: newSeasonName.trim() });
    setSeasonActionPending(false);
    if (res.success) {
      setNewSeasonName("");
      setShowAddSeasonModal(false);
      router.refresh();
    } else {
      setSeasonActionMsg(res.message);
    }
  };

  const handleUpdateSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSeason || !editingSeason.name.trim()) return;
    setSeasonActionPending(true);
    setSeasonActionMsg(null);
    const res = await updateSeasonAction({
      leagueId: league.id,
      seasonId: editingSeason.id,
      name: editingSeason.name.trim(),
    });
    setSeasonActionPending(false);
    if (res.success) {
      setEditingSeason(null);
      router.refresh();
    } else {
      setSeasonActionMsg(res.message);
    }
  };

  const handleCreateDivision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDivisionName.trim() || !newDivisionSeasonId) return;
    setDivisionActionPending(true);
    setDivisionActionMsg(null);
    const res = await createDivisionAction({
      leagueId: league.id,
      seasonId: newDivisionSeasonId,
      name: newDivisionName.trim(),
    });
    setDivisionActionPending(false);
    if (res.success) {
      setNewDivisionName("");
      setShowAddDivisionModal(false);
      router.refresh();
    } else {
      setDivisionActionMsg(res.message);
    }
  };

  const handleUpdateDivision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDivision || !editingDivision.name.trim()) return;
    setDivisionActionPending(true);
    setDivisionActionMsg(null);
    const res = await updateDivisionAction({
      leagueId: league.id,
      divisionId: editingDivision.id,
      seasonId: editingDivision.season_id,
      name: editingDivision.name.trim(),
    });
    setDivisionActionPending(false);
    if (res.success) {
      setEditingDivision(null);
      router.refresh();
    } else {
      setDivisionActionMsg(res.message);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim() || !newTeamDivisionId) return;
    setTeamActionPending(true);
    setTeamActionMsg(null);
    const res = await createTeamAction({
      leagueId: league.id,
      divisionId: newTeamDivisionId,
      name: newTeamName.trim(),
    });
    setTeamActionPending(false);
    if (res.success) {
      setNewTeamName("");
      setShowAddTeamModal(false);
      router.refresh();
    } else {
      setTeamActionMsg(res.message);
    }
  };

  const handleUpdateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTeamModal || !editTeamModal.name.trim()) return;
    setTeamActionPending(true);
    setTeamActionMsg(null);
    if (editTeamModal.createGhlInvoiceNow && editTeamModal.paymentMethod==="team_manager" &&
      !window.confirm("Create a GoHighLevel invoice for "+editTeamModal.managerEmail+" for "+cad(Math.round(Number(editTeamModal.teamFeeDollars)*100))+"?")) {
        setTeamActionPending(false);return;
    }
    const res = await updateTeamAction({
      leagueId: league.id,
      entryId: editTeamModal.entryId,
      teamId: editTeamModal.teamId,
      name: editTeamModal.name.trim(),
      divisionId: editTeamModal.divisionId,
    });
    if (res.success) {
      const teamFeeCents = Math.round((parseFloat(editTeamModal.teamFeeDollars) || 0) * 100);
      const playerFeeCents = Math.round((parseFloat(editTeamModal.playerFeeDollars) || 0) * 100);

      const billRes = await saveTeamBillingConfigAction({
        leagueId: league.id,
        entryId: editTeamModal.entryId,
        teamName: editTeamModal.name.trim(),
        paymentMethod: editTeamModal.paymentMethod,
        teamFeeCents,
        playerFeeCents,
        managerEmail: editTeamModal.managerEmail,

        createGhlInvoiceNow: editTeamModal.paymentMethod==="team_manager" && editTeamModal.createGhlInvoiceNow,
      });
      setTeamActionPending(false);
      if (billRes.success) {
        setEditTeamModal(null);
        router.refresh();
      } else {
        setTeamActionMsg(billRes.message);
      }
    } else {
      setTeamActionPending(false);
      setTeamActionMsg(res.message);
    }
  };

  const handleUpdatePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPlayerModal || !editPlayerModal.name.trim()) return;
    setPlayerActionPending(true);
    setPlayerActionMsg(null);

    const res = await updateRosterPlayerAction({
      leagueId: league.id,
      rosterMembershipId: editPlayerModal.rosterMembershipId,
      playerId: editPlayerModal.playerId,
      teamEntryId: editPlayerModal.teamEntryId,
      name: editPlayerModal.name.trim(),
      email: editPlayerModal.email.trim(),
      jersey: editPlayerModal.jersey ? parseInt(editPlayerModal.jersey, 10) : null,
      position: editPlayerModal.position,
      status: editPlayerModal.status,

    });
    setPlayerActionPending(false);
    if (res.success) {
      setEditPlayerModal(null);
      router.refresh();
    } else {
      setPlayerActionMsg(res.message);
    }
  };

  const handleCreatePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlayerName.trim() || !newPlayerTeamEntryId) return;
    setPlayerActionPending(true);
    setPlayerActionMsg(null);
    const res = await createRosterPlayerAction({
      leagueId: league.id,
      teamEntryId: newPlayerTeamEntryId,
      playerName: newPlayerName.trim(),
      jerseyNumber: newPlayerJersey ? parseInt(newPlayerJersey, 10) : undefined,
      position: newPlayerPosition,
      status: newPlayerStatus,
      email: newPlayerEmail.trim() || undefined,
    });
    setPlayerActionPending(false);
    if (res.success) {
      setNewPlayerName("");
      setNewPlayerEmail("");
      setNewPlayerJersey("");
      setShowAddPlayerModal(false);
      router.refresh();
    } else {
      setPlayerActionMsg(res.message);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkRosterDivisionId || !bulkRosterCsv.trim()) return;
    setBulkRosterPending(true);
    setBulkRosterMsg(null);
    const res = await bulkImportTeamsAndRostersAction({
      leagueId: league.id,
      divisionId: bulkRosterDivisionId,
      csvData: bulkRosterCsv.trim(),
    });
    setBulkRosterPending(false);
    if (res.success) {
      setBulkRosterMsg({ success: true, text: res.message });
      setBulkRosterCsv("");
      setTimeout(() => {
        setShowBulkRosterModal(false);
        setBulkRosterMsg(null);
      }, 1500);
      router.refresh();
    } else {
      setBulkRosterMsg({ success: false, text: res.message });
    }
  };

  const handleCreateGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gameHomeEntry || !gameAwayEntry || !gameStartsAt) return;
    if (gameHomeEntry === gameAwayEntry) {
      setGameActionMsg("Home and away teams must be different.");
      return;
    }
    if (!gameVenue || !home || !away || home.division_id!==away.division_id) {
      setGameActionMsg("Choose teams in one division and a rink with a time zone.");return;
    }
    if (!window.confirm([home.name+" vs "+away.name, home.season_name+" · "+home.division_name,
      gameVenue.name+" · "+rinks.find(r=>r.id===gameRinkId)?.name,
      gameStartsAt.replace("T"," ")+" "+gameVenue.time_zone, duration+" minutes · "+(stage==="regular"?"Regular season":"Playoffs")].join("\n"))) return;
    setGameActionPending(true);
    setGameActionMsg(null);
    const res = await createGameAction({
      leagueId: league.id,
      homeEntryId: gameHomeEntry,
      awayEntryId: gameAwayEntry,
      localStart:gameStartsAt,duration,stage,status:"scheduled",rinkId:gameRinkId,
    });
    setGameActionPending(false);
    if (res.success) {
      setShowAddGameModal(false);
      router.refresh();
    } else {
      setGameActionMsg(res.message);
    }
  };

  const handleStartGame = async (gameId: string) => {
    setGameStatusPending(true);
    setGameStatusMsg(null);
    try {
      const result = await startLeagueGameAction(league.id, gameId);
      if (result.success) router.refresh();
      else setGameStatusMsg(result.message);
    } finally {
      setGameStatusPending(false);
    }
  };

  const handleRecordPlay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSelectedGame || !recordEventTeamEntryId || activeSelectedGame.status!=="in_progress") return;
    if (recordEventType === "goal") {
      if (recordAssistOneId && recordAssistTwoId && recordAssistOneId === recordAssistTwoId) {
        setRecordEventMsg("Assist 1 and Assist 2 cannot be the same player.");
        return;
      }
      if (recordEventPlayerId && (recordAssistOneId === recordEventPlayerId || recordAssistTwoId === recordEventPlayerId)) {
        setRecordEventMsg("A scorer cannot assist their own goal.");
        return;
      }
    }
    setRecordEventPending(true);
    setRecordEventMsg(null);
    const clock = String(new FormData(e.currentTarget as HTMLFormElement).get("clock") || "");
    const [minutes, seconds] = clock.split(":").map(Number);
    const res = await recordGamePlayEventAction({
      leagueId: league.id,
      gameId: activeSelectedGame.id,
      eventKind: recordEventType,
      teamEntryId: recordEventTeamEntryId,
      playerId: recordEventPlayerId,
      clientEventId: eventKey,
      clockSecondsRemaining: minutes * 60 + seconds,
      assistOneId: recordEventType === "goal" ? (recordAssistOneId || undefined) : undefined,
      assistTwoId: recordEventType === "goal" ? (recordAssistTwoId || undefined) : undefined,
      penaltyMinutes: recordEventType === "penalty" ? recordPenaltyMinutes : undefined,
      period: recordEventPeriod,
    });
    setRecordEventPending(false);
    if (res.success) {
      setShowRecordPlayModal(false);
      setRecordEventPlayerId("");
      setRecordAssistOneId("");
      setRecordAssistTwoId("");
      router.refresh();
    } else {
      setRecordEventMsg(res.message);
    }
  };

  // Filtered lists
  const filteredDivisions = divisionSeasonFilter === "all"
    ? divisions
    : divisions.filter((d) => d.season_id === divisionSeasonFilter);

  const filteredTeams = selectedDivisionFilter === "all"
    ? teams
    : teams.filter((t) => t.division_id === selectedDivisionFilter);

  const filteredRoster = rosterPlayers.filter((p) => {
    const parentTeam = teams.find((t) => t.entry_id === p.teamEntryId);
    if (rosterSeasonFilter !== "all" && parentTeam?.season_name !== rosterSeasonFilter) return false;
    if (rosterDivisionFilter !== "all" && parentTeam?.division_name !== rosterDivisionFilter) return false;
    if (rosterTeamFilter !== "all" && p.teamEntryId !== rosterTeamFilter) return false;
    if (rosterStatusFilter === "cleared" && p.status !== "active") return false;
    if (rosterStatusFilter === "waiver" && p.status === "active") return false;
    return true;
  });

  const filteredGames = games.filter((g) => {
    const homeTeam = teams.find((t) => t.name === g.home_name);
    const awayTeam = teams.find((t) => t.name === g.away_name);
    if (scheduleSeasonFilter !== "all" && homeTeam?.season_name !== scheduleSeasonFilter && awayTeam?.season_name !== scheduleSeasonFilter) return false;
    if (scheduleDivisionFilter !== "all" && homeTeam?.division_name !== scheduleDivisionFilter && awayTeam?.division_name !== scheduleDivisionFilter) return false;
    if (scheduleTeamFilter !== "all" && homeTeam?.entry_id !== scheduleTeamFilter && awayTeam?.entry_id !== scheduleTeamFilter) return false;
    return true;
  });

  const activeSelectedGame = games.find((g) => g.id === selectedGameId) || games[0] || null;

  // Selected game goals & events
  const selectedGameEvents = activeSelectedGame
    ? gameEvents.filter((e) => e.game_id === activeSelectedGame.id)
    : [];

  const homeTeamPlayers = activeSelectedGame?.home_entry_id
    ? rosterPlayers.filter((p) => p.status === "active" && p.teamEntryId === activeSelectedGame.home_entry_id)
    : [];
  const awayTeamPlayers = activeSelectedGame?.away_entry_id
    ? rosterPlayers.filter((p) => p.status === "active" && p.teamEntryId === activeSelectedGame.away_entry_id)
    : [];

  const regulationPeriods = activeSelectedGame?.periodCount ?? 3;


  const publicScheduleUrl = `/api/switch-league?league=${league.id}&redirect=/schedule`;

  return (
    <div className="admin-light" data-scheduler={data.schedulerOnly}
      style={{
        minHeight: "100vh",
        background: "#ffffff",
        color: "#182433",
        width: "100%",
      }}
    >
      {/* Top Header & Horizontal Nav Bar: Sticky to top per Client Requirements */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          background: "#ffffff",
          boxShadow: "0 4px 20px rgba(0, 0, 0, 0.4)",
        }}
      >
        {/* Top Header Row with Left-Aligned Title + League Switcher & Top-Right Tools */}
        <header
          style={{
            background: "#ffffff",
            borderBottom: "1px solid #dce3eb",
          }}
        >
        <div
          className="admin-header-inner"
          style={{
            maxWidth: "1360px",
            margin: "0 auto",
            padding: "14px 48px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
            flexWrap: "nowrap",
          }}
        >
        {/* Left: League Crest + League Selector */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <Link
            href="/admin"
            title="Return to Central Leagues Console"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              color: "var(--muted)",
              textDecoration: "none",
              fontSize: "12px",
              fontWeight: 700,
              padding: "7px 12px",
              background: "#f7f9fc",
              border: "1px solid #cbd5e1",
              borderRadius: "8px",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            Leagues
          </Link>

          <div style={{ width: "1px", height: "24px", background: "#dce3eb", flexShrink: 0 }} />

          <div
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "8px",
              background: "#155bc4",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 900,
              fontSize: "16px",
              flexShrink: 0,
            }}
          >
            {league.name.charAt(0).toUpperCase()}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flexWrap: "wrap" }}>
            {allLeagues.length > 1 ? (
              <select
                value={league.id}
                onChange={(e) => router.push(`/admin/league/${e.target.value}`)}
                style={{
                  background: "#ffffff",
                  color: "#182433",
                  border: "1px solid #cbd5e1",
                  borderRadius: "8px",
                  padding: "6px 12px",
                  fontSize: "15px",
                  fontWeight: 800,
                  cursor: "pointer",
                  outline: "none",
                }}
                title="Switch Active League"
              >
                {allLeagues.map((l) => (
                  <option key={l.id} value={l.id} style={{ background: "#ffffff", color: "#182433" }}>
                    {l.name}
                  </option>
                ))}
              </select>
            ) : (
              <span style={{ fontSize: "16px", fontWeight: 800, color: "#182433", whiteSpace: "normal" }}>
                {league.name}
              </span>
            )}

            <span
              style={{
                fontSize: "10px",
                fontWeight: 800,
                color: "#155bc4",
                letterSpacing: "0.5px",
                background: "rgba(255, 255, 255, 0.06)",
                padding: "3px 8px",
                borderRadius: "4px",
                textTransform: "uppercase",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              LEAGUE DASHBOARD
            </span>
          </div>
        </div>

        {/* Right Tools: Public Schedule & Settings */}
        <div className="admin-header-actions" style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
          <a
            href={publicScheduleUrl}
            target="_blank"
            rel="noreferrer"
            className="button button-sm button-outline"
            style={{ fontSize: "12px", padding: "7px 14px", textDecoration: "none", whiteSpace: "nowrap" }}
            title="Open the front-end schedule for this league"
          >
            Public schedule
          </a>

          <button
            type="button"
            onClick={() => setTab("settings")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 14px",
              background: activeTab === "settings" ? "#155bc4" : "#f7f9fc",
              color: activeTab === "settings" ? "#ffffff" : "#182433",
              border: "1px solid #cbd5e1",
              borderRadius: "8px",
              fontSize: "12.5px",
              fontWeight: 700,
              cursor: "pointer",
              transition: "all 0.15s ease",
              whiteSpace: "nowrap",
            }}
            hidden={data.schedulerOnly} title="League Settings & Branding"
          >

            <span>Settings</span>
          </button>
        </div>
        </div>
      </header>

      {/* Main Tab Navigation Bar: Desktop Horizontal / Mobile Hamburger Drawer */}
      <nav
        className="admin-nav-desktop"
        style={{
          background: "#ffffff",
          borderBottom: "1px solid #dce3eb",
        }}
      >
        <div
          className="admin-nav-inner"
          style={{
            maxWidth: "1360px",
            margin: "0 auto",
            padding: "0 48px",
            display: "flex",
            gap: "4px",
            overflowX: "auto",
          }}
        >
        {mainNavTabs.map((item) => {
          const isActive = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "12px 16px",
                border: "none",
                borderBottom: isActive ? `3px solid #155bc4` : "3px solid transparent",
                background: "transparent",
                color: isActive ? "#155bc4" : "#475569",
                fontSize: "13px",
                fontWeight: isActive ? 800 : 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
                transition: "all 0.15s ease",
              }}
            >
              <span>{item.label}</span>
            </button>
          );
        })}
        </div>
      </nav>

      {/* Mobile Hamburger Bar & Slide-Out Menu */}
      <div className="admin-mobile-bar">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open league navigation menu"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            background: "#f7f9fc",
            color: "#182433",
            border: "1px solid #cbd5e1",
            borderRadius: "8px",
            padding: "8px 12px",
            fontSize: "13px",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          <span>☰</span>
          <span>Menu</span>
        </button>
        <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#155bc4" }}>
          {mainNavTabs.find((t) => t.key === activeTab)?.label || (activeTab === "settings" ? "Settings" : "Overview")}
          {seasons[0]?.name ? ` · ${seasons[0].name}` : ""}
        </span>
      </div>

      {mobileMenuOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
          }}
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            style={{
              width: "280px",
              maxWidth: "85vw",
              height: "100%",
              background: "#ffffff",
              borderRight: "1px solid #dce3eb",
              padding: "18px 14px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              overflowY: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "14px", color: "#155bc4" }}>{league.name}</strong>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                style={{ background: "none", border: "none", color: "#475569", fontSize: "20px", cursor: "pointer" }}
              >
                Close
              </button>
            </div>
            {(data.schedulerOnly ? mainNavTabs : [...mainNavTabs, { key: "settings", label: "Settings" }]).map((item) => {
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 14px",
                    borderRadius: "8px",
                    border: isActive ? `1px solid #155bc4` : "1px solid transparent",
                    background: isActive ? "rgba(199, 244, 80, 0.12)" : "#0d1b24",
                    color: isActive ? "#155bc4" : "#475569",
                    fontSize: "14px",
                    fontWeight: isActive ? 800 : 600,
                    cursor: "pointer",
                  }}
                >
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      </div>

      {/* Main Content Area - Full width with clean 1-inch padding */}
      <main className="admin-main-inner" style={{ padding: "24px 48px", maxWidth: "1360px", margin: "0 auto" }}>
        {data.sandbox && <p className="test-mode">Test mode · Live billing and outbound email are off.</p>}
        {/* Tab 1: Overview */}
        {activeTab === "overview" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
            <div><button className="button primary" disabled={teams.length<2} onClick={()=>setShowAddGameModal(true)}>Add game</button></div>
            {/* Quick Stats Grid: Teams, Players, Games this week, Collected, Outstanding */}
            {(() => {
              const nowMs = Date.now();
              const weekEndMs = nowMs + 7 * 86400000;
              const gamesThisWeek = games.filter((g) => {
                const t = new Date(g.starts_at).getTime();
                return t >= nowMs - 86400000 && t <= weekEndMs;
              }).length;
              const totalFeeCents = teams.reduce((sum, t) => sum + (t.teamFeeCents || 0), 0);
              const totalCollectedCents =
                teams.reduce((sum, t) => sum + (t.paidCents || 0), 0) +
                rosterPlayers.reduce((sum, p) => sum + (p.paidCents || 0), 0);
              const totalOutstandingCents = Math.max(0, totalFeeCents - totalCollectedCents);

              return (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => setTab("teams")}
                    style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px", width: "100%", textAlign: "left", cursor: "pointer", background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "16px" }}
                  >
                    <span style={{ fontSize: "11.5px", color: "var(--muted)" }}>Teams</span>
                    <div style={{ fontSize: "24px", fontWeight: 900, color: "#155bc4" }}>
                      {teams.length}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("rosters")}
                    style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px", width: "100%", textAlign: "left", cursor: "pointer", background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "16px" }}
                  >
                    <span style={{ fontSize: "11.5px", color: "var(--muted)" }}>Players</span>
                    <div style={{ fontSize: "24px", fontWeight: 900, color: "#182433" }}>
                      {rosterPlayers.length || rosterCount}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("schedule")}
                    style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px", width: "100%", textAlign: "left", cursor: "pointer", background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "16px" }}
                  >
                    <span style={{ fontSize: "11.5px", color: "var(--muted)" }}>Games this week</span>
                    <div style={{ fontSize: "24px", fontWeight: 900, color: "#075f99" }}>
                      {gamesThisWeek}
                    </div>
                    <span style={{ fontSize: "11px", color: "var(--muted)" }}>{games.length} total scheduled</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("teams")}
                    style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px", width: "100%", textAlign: "left", cursor: "pointer", background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "16px" }}
                  >
                    <span style={{ fontSize: "11.5px", color: "var(--muted)" }}>Collected</span>
                    <div style={{ fontSize: "24px", fontWeight: 900, color: "#087548" }}>
                      {cad(totalCollectedCents)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("teams")}
                    style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px", width: "100%", textAlign: "left", cursor: "pointer", background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "16px" }}
                  >
                    <span style={{ fontSize: "11.5px", color: "var(--muted)" }}>Outstanding</span>
                    <div style={{ fontSize: "24px", fontWeight: 900, color: totalOutstandingCents > 0 ? "#905400" : "var(--muted)" }}>
                      {cad(totalOutstandingCents)}
                    </div>
                  </button>
                </div>
              );
            })()}

            {/* Upcoming Games & Needs Review */}
            {(() => {
              const nowMs = Date.now();
              const upcomingGames = games.filter(
                (g) => g.status === "scheduled" && new Date(g.starts_at).getTime() >= nowMs,
              );
              const needsReviewGames = games.filter(
                (g) => g.status !== "final" && new Date(g.starts_at).getTime() < nowMs,
              );
              return (
                <>
                  <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", overflow: "hidden" }}>
                    <div style={{ padding: "14px 18px", borderBottom: "1px solid #dce3eb", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "13.5px", fontWeight: 700, color: "#182433" }}>
                        Upcoming Games ({upcomingGames.length})
                      </span>
                      <button type="button" onClick={() => setTab("schedule")} style={{ background: "none", border: "none", color: "#155bc4", cursor: "pointer", fontSize: "12px", fontWeight: 700 }}>
                        View schedule
                      </button>
                    </div>
                    {upcomingGames.length > 0 ? (
                      <table className="table" style={{ width: "100%", margin: 0, fontSize: "12px" }}>
                        <thead>
                          <tr>
                            <th style={{ width: "140px" }}>TIME</th>
                            <th>MATCHUP</th>
                            <th>RINK / VENUE</th>
                            <th style={{ width: "100px", textAlign: "right" }}>STATUS</th>
                            <th style={{ width: "130px", textAlign: "right" }}>ACTIONS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {upcomingGames.slice(0, 5).map((g) => (
                            <tr key={g.id}>
                              <td>{new Date(g.starts_at).toLocaleDateString("en-CA",{timeZone:g.zone})} {new Date(g.starts_at).toLocaleTimeString('en-CA', { timeZone:g.zone,hour12:false, hour: '2-digit', minute: '2-digit' })}</td>
                              <td><strong>{g.away_name}</strong> ({g.away_score ?? 0}) @ <strong>{g.home_name}</strong> ({g.home_score ?? 0})</td>
                              <td style={{ color: "var(--muted)" }}>{g.rink_name}</td>
                              <td style={{ textAlign: "right" }}>
                                <span className="badge" style={{ fontSize: "9.5px" }}>{g.status.toUpperCase()}</span>
                              </td>
                              <td style={{ textAlign: "right" }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedGameId(g.id);
                                    setTab("gamecentre");
                                  }}
                                  className="button button-sm button-outline"
                                  style={{ fontSize: "11px", padding: "3px 8px" }}
                                >
                                  Game centre
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div style={{ padding: "24px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>
                        No upcoming scheduled games.
                      </div>
                    )}
                  </div>

                  {needsReviewGames.length > 0 && (
                    <div style={{ background: "#ffffff", border: "1px solid rgba(245, 158, 11, 0.35)", borderRadius: "12px", overflow: "hidden" }}>
                      <div style={{ padding: "12px 18px", borderBottom: "1px solid #dce3eb", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "#905400" }}>
                          Needs Review · Past Unfinished Games ({needsReviewGames.length})
                        </span>
                      </div>
                      <table className="table" style={{ width: "100%", margin: 0, fontSize: "12px" }}>
                        <tbody>
                          {needsReviewGames.slice(0, 5).map((g) => (
                            <tr key={g.id}>
                              <td style={{ width: "140px" }}>{new Date(g.starts_at).toLocaleDateString("en-CA",{timeZone:g.zone})}</td>
                              <td><strong>{g.away_name}</strong> ({g.away_score ?? 0}) @ <strong>{g.home_name}</strong> ({g.home_score ?? 0})</td>
                              <td style={{ color: "var(--muted)" }}>{g.rink_name}</td>
                              <td style={{ textAlign: "right" }}>
                                <span className="badge" style={{ fontSize: "9.5px", color: "#905400" }}>{g.status.toUpperCase()}</span>
                              </td>
                              <td style={{ textAlign: "right" }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedGameId(g.id);
                                    setTab("gamecentre");
                                  }}
                                  className="button button-sm button-outline"
                                  style={{ fontSize: "11px", padding: "3px 8px" }}
                                >
                                  Review in Game centre
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {/* Tab 2: Seasons & divisions (Clickable drill-downs per Video 1 & Mark Meeting) */}
        {activeTab === "seasons" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <label style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600, whiteSpace: "nowrap" }}>Filter by Season:</label>
                <select
                  value={divisionSeasonFilter}
                  onChange={(e) => setDivisionSeasonFilter(e.target.value)}
                  style={{
                    background: "#ffffff",
                    color: "#182433",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    padding: "6px 12px",
                    fontSize: "12.5px",
                    minWidth: "180px",
                  }}
                >
                  <option value="all">All seasons</option>
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({divisions.filter((d) => d.season_id === s.id).length})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setShowAddSeasonModal(true)}
                  className="button button-sm primary"
                  style={{ fontSize: "12px", padding: "6px 14px", fontWeight: 700 }}
                >
                  + Add Season
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddDivisionModal(true)}
                  className="button button-sm button-outline"
                  style={{ fontSize: "12px", padding: "6px 14px" }}
                  disabled={seasons.length === 0}
                >
                  + Add Division
                </button>
              </div>
            </div>

            {/* Grid directory of divisions with sticky header and click-to-edit drill-down */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", overflowY: "auto", maxHeight: "550px" }}>
              <div style={{ padding: "14px 18px", borderBottom: "1px solid #dce3eb", position: "sticky", top: 0, background: "#ffffff", zIndex: 10 }}>
                <h4 style={{ margin: 0, fontSize: "13.5px" }}>Divisions</h4>
              </div>
              <table className="table" style={{ width: "100%", margin: 0, fontSize: "12.5px" }}>
                <thead style={{ position: "sticky", top: "45px", zIndex: 9, background: "#ffffff" }}>
                  <tr>
                    <th>DIVISION (CLICK TO EDIT)</th>
                    <th>PARENT SEASON</th>
                    <th>REGISTERED TEAMS</th>
                    <th style={{ textAlign: "right" }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDivisions.map((div) => {
                    const divTeams = teams.filter((t) => t.division_name === div.name);
                    return (
                      <tr key={div.id}>
                        <td>
                          <button
                            type="button"
                            onClick={() => setEditingDivision({ id: div.id, name: div.name, season_id: div.season_id })}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              color: "#155bc4",
                              fontWeight: 700,
                              fontSize: "13px",
                              cursor: "pointer",
                              textDecoration: "underline",
                            }}
                            title="Click to edit division"
                          >
                            {div.name}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => {
                              const s = seasons.find((x) => x.id === div.season_id);
                              if (s) setEditingSeason({ id: s.id, name: s.name });
                            }}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              color: "var(--text)",
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                            title="Click to edit season"
                          >
                            {div.season_name}
                          </button>
                        </td>
                        <td>
                          <span className="badge" style={{ fontSize: "10.5px" }}>
                            {divTeams.length} {divTeams.length === 1 ? "team" : "teams"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDivisionFilter(div.id);
                              setTab("teams");
                            }}
                            className="button button-sm button-outline"
                            style={{ fontSize: "11px", padding: "3px 8px" }}
                          >
                            View Teams
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredDivisions.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ textAlign: "center", padding: "30px", color: "var(--muted)" }}>
                        No divisions found for current season. Click "+ Add Division" above to set up competition flights.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Seasons Directory Table with sticky header */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", overflowY: "auto", maxHeight: "400px" }}>
              <div style={{ padding: "14px 18px", borderBottom: "1px solid #dce3eb", position: "sticky", top: 0, background: "#ffffff", zIndex: 10 }}>
                <h4 style={{ margin: 0, fontSize: "13.5px" }}>All Seasons ({seasons.length})</h4>
              </div>
              <table className="table" style={{ width: "100%", margin: 0, fontSize: "12.5px" }}>
                <thead style={{ position: "sticky", top: "45px", zIndex: 9, background: "#ffffff" }}>
                  <tr>
                    <th>SEASON NAME (CLICK TO EDIT)</th>
                    <th>DIVISIONS COUNT</th>
                    <th style={{ textAlign: "right" }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {seasons.map((s) => {
                    const sDivs = divisions.filter((d) => d.season_id === s.id);
                    return (
                      <tr key={s.id}>
                        <td>
                          <button
                            type="button"
                            onClick={() => setEditingSeason({ id: s.id, name: s.name })}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              color: "#155bc4",
                              fontWeight: 700,
                              fontSize: "13px",
                              cursor: "pointer",
                              textDecoration: "underline",
                            }}
                            title="Click to rename season"
                          >
                            {s.name}
                          </button>
                        </td>
                        <td>
                          <span className="badge" style={{ fontSize: "10.5px" }}>
                            {sDivs.length} divisions
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            onClick={() => setEditingSeason({ id: s.id, name: s.name })}
                            className="button button-sm button-outline"
                            style={{ fontSize: "11px", padding: "3px 8px" }}
                          >
                            Edit Season
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {(activeTab==="teams" || activeTab==="rosters") && !defaultDivision && <p role="alert">Create a division before adding a team or importing a roster.</p>}
        {/* Tab 3: Teams (Clean Standardized Layout per Mark Meeting) */}
        {activeTab === "teams" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <label style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600, whiteSpace: "nowrap" }}>Filter by Division:</label>
                <select
                  value={selectedDivisionFilter}
                  onChange={(e) => setSelectedDivisionFilter(e.target.value)}
                  style={{
                    width: "auto",
                    background: "#ffffff",
                    color: "var(--text)",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    padding: "6px 12px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    minWidth: "180px",
                  }}
                >
                  <option value="all">All Divisions ({teams.length} teams)</option>
                  {divisions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} · {d.season_name} ({teams.filter((t) => t.division_id === d.id).length})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => {setNewTeamDivisionId(defaultDivision);setShowAddTeamModal(true);}}
                  className="button button-sm primary"
                  style={{ fontSize: "12px", padding: "6px 14px", fontWeight: 700 }}
                  disabled={!defaultDivision}
                >
                  + Add Team
                </button>
                <button
                  type="button"
                  onClick={() => {setBulkRosterDivisionId(defaultDivision);setShowBulkRosterModal(true);}}
                  className="button button-sm button-outline"
                  style={{ fontSize: "12px", padding: "6px 14px" }}
                  disabled={!defaultDivision}
                >
                  Import roster
                </button>
              </div>
            </div>

            {/* Teams Table with Sticky Header */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", overflowY: "auto", maxHeight: "600px" }}>
              <table className="table" style={{ width: "100%", margin: 0, fontSize: "12.5px" }}>
                <thead style={{ position: "sticky", top: 0, zIndex: 10, background: "#ffffff" }}>
                  <tr>
                    <th>Team</th>
                    <th>DIVISION</th>
                    <th>PAYMENT METHOD</th>
                    <th style={{ textAlign: "right" }}>TEAM FEE</th>
                    <th style={{ textAlign: "right" }}>PAID TO DATE</th>
                    <th style={{ textAlign: "right" }}>OUTSTANDING</th>
                    <th style={{ textAlign: "right" }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTeams.map((t) => {
                    const method = t.paymentMethod || "team_manager";
                    const teamFeeCents = t.teamFeeCents || 0;
                    const teamRosterCount = rosterPlayers.filter((p) => p.teamEntryId === t.entry_id).length;
                    const playerPaidSum = rosterPlayers
                      .filter((p) => p.teamEntryId === t.entry_id)
                      .reduce((sum, p) => sum + (p.paidCents || 0), 0);
                    const paidCents = playerPaidSum + (t.paidCents || 0);
                    const outstandingCents = Math.max(0, teamFeeCents - paidCents);

                    return (
                      <tr key={t.entry_id}>
                        <td>
                          <button
                            type="button"
                            onClick={() => {
                              const curDiv = divisions.find((d) => d.id === t.division_id);
                              setEditTeamModal({
                                entryId: t.entry_id,
                                teamId: t.id,
                                name: t.name,
                                divisionId: curDiv?.id || divisions[0]?.id || "",
                                paymentMethod: method,
                                teamFeeDollars: teamFeeCents > 0 ? (teamFeeCents / 100).toFixed(2) : "",
                                playerFeeDollars: t.playerFeeCents ? (t.playerFeeCents / 100).toFixed(2) : "",
                                managerEmail: t.managerEmail || "",

                                createGhlInvoiceNow: false,
                              });
                            }}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              color: "#155bc4",
                              fontWeight: 700,
                              fontSize: "13px",
                              cursor: "pointer",
                              textDecoration: "underline",
                              textAlign: "left",
                            }}
                            title="Click to edit team & payment settings"
                          >
                            {t.name} <span className="edit-link">Edit</span>
                          </button>
                        </td>
                        <td>
                          <span className="badge" style={{ fontSize: "10.5px" }}>
                            {t.division_name}
                          </span>
                        </td>
                        <td>
                          <span
                            className="badge"
                            style={{
                              fontSize: "10.5px",
                              background: method === "team_manager" ? "rgba(59, 130, 246, 0.15)" : "rgba(16, 185, 129, 0.15)",
                              color: method === "team_manager" ? "#60a5fa" : "#34d399",
                            }}
                          >
                            {method === "team_manager" ? "Team Manager Pays" : "Players Pay Individually"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {cad(teamFeeCents)}
                        </td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#087548" }}>
                          {cad(paidCents)}
                        </td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: outstandingCents > 0 ? "#905400" : "var(--muted)", fontWeight: outstandingCents > 0 ? 700 : 400 }}>
                          {cad(outstandingCents)}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            <button
                              type="button"
                              onClick={() => {
                                setRosterTeamFilter(t.entry_id);
                                setTab("rosters");
                              }}
                              className="button button-sm button-outline"
                              style={{ fontSize: "11px", padding: "4px 10px" }}
                            >
                              Roster <span className="badge">{teamRosterCount}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredTeams.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: "30px", color: "var(--muted)" }}>
                        No teams found for this division filter. Click "+ Add Team" to register club entries.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Rosters (Single-Row Filters, Bulk Import, Email Field, Sticky Table) */}
        {activeTab === "rosters" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
              <h3 style={{ margin: 0, fontSize: "15.5px" }}>Rosters ({filteredRoster.length})</h3>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setShowAddPlayerModal(true)}
                  className="button button-sm primary"
                  style={{ fontSize: "12px", padding: "6px 14px", fontWeight: 700 }}
                  disabled={teams.length === 0}
                >
                  + Add Player
                </button>
                <button
                  type="button"
                  onClick={() => {setBulkRosterDivisionId(defaultDivision);setShowBulkRosterModal(true);}}
                  className="button button-sm button-outline"
                  style={{ fontSize: "12px", padding: "6px 14px" }}
                  disabled={!defaultDivision}
                >
                  Import roster
                </button>
              </div>
            </div>

            {/* Filter Bar: Single-Row Horizontal Filters (Season, Division, Team, Clearance Status per Mark Meeting) */}
            <div className="admin-filter-bar" style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "10px", flexWrap: "wrap", background: "#ffffff", padding: "12px 16px", borderRadius: "10px", border: "1px solid #dce3eb" }}>
              <select
                value={rosterSeasonFilter}
                onChange={(e) => setRosterSeasonFilter(e.target.value)}
                style={{ flex: "1 1 160px", maxWidth: "240px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Seasons</option>
                {seasons.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={rosterDivisionFilter}
                onChange={(e) => setRosterDivisionFilter(e.target.value)}
                style={{ flex: "1 1 160px", maxWidth: "240px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Divisions</option>
                {divisions.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                value={rosterTeamFilter}
                onChange={(e) => setRosterTeamFilter(e.target.value)}
                style={{ flex: "1 1 160px", maxWidth: "240px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Teams</option>
                {teams.map((t) => (
                  <option key={t.entry_id} value={t.entry_id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <select
                value={rosterStatusFilter}
                onChange={(e) => setRosterStatusFilter(e.target.value)}
                style={{ flex: "1 1 160px", maxWidth: "240px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Eligibility</option>
                <option value="cleared">Eligible</option>
                <option value="waiver">Blocked (Waiver / Payment / Suspension)</option>
              </select>
            </div>

            {/* Rosters Table with Sticky Header */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", overflowY: "auto", maxHeight: "650px" }}>
              <table className="table" style={{ width: "100%", margin: 0, fontSize: "12.5px" }}>
                <thead style={{ position: "sticky", top: 0, zIndex: 10, background: "#ffffff" }}>
                  <tr>
                    <th>PLAYER NAME (CLICK TO EDIT)</th>
                    <th>EMAIL</th>
                    <th>TEAM</th>
                    <th>Number</th>
                    <th>POSITION</th>
                    <th style={{ textAlign: "right" }}>BILLED</th>
                    <th style={{ textAlign: "right" }}>PAID TO DATE</th>
                    <th style={{ textAlign: "right" }}>OUTSTANDING</th>
                    <th>WAIVER</th>
                    <th>PAYMENT</th>
                    <th>SUSPENSION</th>
                    <th style={{ textAlign: "right" }}>ELIGIBLE</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((p) => {
                    const isCleared = p.status === "active";
                    const parentTeam = teams.find((t) => t.entry_id === p.teamEntryId);
                    const isTeamManagerPays = (parentTeam?.paymentMethod || "team_manager") === "team_manager";
                    const teamPlayersCount = Math.max(1, rosterPlayers.filter((rp) => rp.teamEntryId === p.teamEntryId).length);
                    const billedCents = isTeamManagerPays
                      ? 0
                      : (parentTeam?.playerFeeCents && parentTeam.playerFeeCents > 0
                          ? parentTeam.playerFeeCents
                          : Math.round((parentTeam?.teamFeeCents || 0) / teamPlayersCount));
                    const paidCents = isTeamManagerPays ? 0 : (p.paidCents || 0);
                    const outstandingCents = Math.max(0, billedCents - paidCents);

                    return (
                      <tr key={p.id}>
                        <td>
                          <button
                            type="button"
                            onClick={() =>
                              setEditPlayerModal({
                                rosterMembershipId: p.id,
                                playerId: p.playerId,
                                teamEntryId: p.teamEntryId,
                                name: p.playerName,
                                email: p.email || "",
                                jersey: p.jerseyNumber !== null && p.jerseyNumber !== undefined ? String(p.jerseyNumber) : "",
                                position: p.position || "F",
                                status: (p.status as "active" | "inactive") || "active",

                              })
                            }
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              color: "#155bc4",
                              fontWeight: 700,
                              fontSize: "13px",
                              cursor: "pointer",
                              textDecoration: "underline",
                              textAlign: "left",
                            }}
                            title="Click to edit player"
                          >
                            {p.playerName}
                          </button>
                        </td>
                        <td style={{ color: "var(--muted)", fontSize: "12px" }}>{p.email || "—"}</td>
                        <td>
                          <span className="badge" style={{ fontSize: "10.5px" }}>{p.teamName}</span>
                        </td>
                        <td>{p.jerseyNumber ? `#${p.jerseyNumber}` : "-"}</td>
                        <td><span style={{ fontWeight: 700 }}>{p.position}</span></td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {cad(billedCents)}
                        </td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#087548" }}>
                          {cad(paidCents)}
                        </td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: outstandingCents > 0 ? "#905400" : "var(--muted)" }}>
                          {cad(outstandingCents)}
                        </td>
                        {(() => {
                          const waiverStatus = isCleared ? "Signed" : "Pending";
                          const paymentStatus = isTeamManagerPays
                            ? "N/A"
                            : outstandingCents > 0
                              ? "Due"
                              : "Paid";
                          const suspensionStatus = "None";
                          const blockReasons: string[] = [];
                          if (waiverStatus !== "Signed") blockReasons.push("Waiver pending");
                          if (paymentStatus === "Due") blockReasons.push("Payment due");
                          const isEligible = blockReasons.length === 0;
                          return (
                            <>
                              <td>
                                <span
                                  className="badge"
                                  style={{
                                    fontSize: "10.5px",
                                    background: waiverStatus === "Signed" ? "rgba(16, 185, 129, 0.16)" : "rgba(245, 158, 11, 0.16)",
                                    color: waiverStatus === "Signed" ? "#087548" : "#f59e0b",
                                  }}
                                >
                                  {waiverStatus}
                                </span>
                              </td>
                              <td>
                                <span
                                  className="badge"
                                  style={{
                                    fontSize: "10.5px",
                                    background:
                                      paymentStatus === "Paid"
                                        ? "rgba(16, 185, 129, 0.16)"
                                        : paymentStatus === "Due"
                                          ? "rgba(245, 158, 11, 0.16)"
                                          : "rgba(148, 163, 184, 0.14)",
                                    color:
                                      paymentStatus === "Paid"
                                        ? "#087548"
                                        : paymentStatus === "Due"
                                          ? "#f59e0b"
                                          : "var(--muted)",
                                  }}
                                >
                                  {paymentStatus}
                                </span>
                              </td>
                              <td style={{ fontSize: "12px", color: "var(--muted)" }}>{suspensionStatus}</td>
                              <td style={{ textAlign: "right" }}>
                                <span
                                  className="badge"
                                  style={{
                                    fontSize: "10.5px",
                                    background: isEligible ? "rgba(16, 185, 129, 0.18)" : "rgba(239, 68, 68, 0.18)",
                                    color: isEligible ? "#087548" : "#b42318",
                                  }}
                                  title={blockReasons.join(", ") || "Eligible to play"}
                                >
                                  {isEligible ? "Eligible" : `Blocked: ${blockReasons.join(", ")}`}
                                </span>
                              </td>
                            </>
                          );
                        })()}
                      </tr>
                    );
                  })}
                  {filteredRoster.length === 0 && (
                    <tr>
                      <td colSpan={12} style={{ textAlign: "center", padding: "30px", color: "var(--muted)" }}>
                        No players found for current filters. Click "+ Add Player" to register athletes.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 5: Schedule */}
        {activeTab === "schedule" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <h3 style={{ margin: 0, fontSize: "15.5px" }}>Schedule ({filteredGames.length})</h3>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setShowAddGameModal(true)}
                  className="button button-sm primary"
                  style={{ fontSize: "12px", padding: "6px 14px", fontWeight: 700 }}
                  disabled={teams.length < 2}
                >
                  Add game
                </button>
                <ScheduleImporter
                  leagueId={league.id}
                  entries={entriesForSchedule}
                  canCreate={!data.schedulerOnly}
                  venues={venues}
                  rinks={rinks}
                />
              </div>
            </div>

            {/* Schedule Filters: Single-Row Horizontal Filters (Season, Division, Team per Video 2 & Mark Meeting) */}
            <div className="admin-filter-bar" style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "10px", flexWrap: "wrap", background: "#ffffff", padding: "12px 16px", borderRadius: "10px", border: "1px solid #dce3eb" }}>
              <select
                value={scheduleSeasonFilter}
                onChange={(e) => setScheduleSeasonFilter(e.target.value)}
                style={{ flex: "1 1 180px", maxWidth: "260px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Seasons</option>
                {seasons.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={scheduleDivisionFilter}
                onChange={(e) => setScheduleDivisionFilter(e.target.value)}
                style={{ flex: "1 1 180px", maxWidth: "260px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Divisions</option>
                {divisions.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                value={scheduleTeamFilter}
                onChange={(e) => setScheduleTeamFilter(e.target.value)}
                style={{ flex: "1 1 180px", maxWidth: "260px", background: "#ffffff", color: "#182433", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px 10px", fontSize: "12px" }}
              >
                <option value="all">All Teams</option>
                {teams.map((t) => (
                  <option key={t.entry_id} value={t.entry_id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Scheduled Matches Table with Sticky Header */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", overflowY: "auto", maxHeight: "550px" }}>
              <div style={{ padding: "14px 18px", borderBottom: "1px solid #dce3eb", position: "sticky", top: 0, background: "#ffffff", zIndex: 10 }}>
                <h4 style={{ margin: 0, fontSize: "13.5px" }}>Scheduled Games ({filteredGames.length})</h4>
              </div>
              <table className="table" style={{ width: "100%", margin: 0, fontSize: "12px" }}>
                <thead style={{ position: "sticky", top: "45px", zIndex: 9, background: "#ffffff" }}>
                  <tr>
                    <th style={{ width: "190px", whiteSpace: "nowrap" }}>DATE &amp; TIME</th>
                    <th>HOME TEAM</th>
                    <th>AWAY TEAM</th>
                    <th>ARENA / RINK</th>
                    <th style={{ width: "100px", textAlign: "right" }}>STATUS</th>
                    <th style={{ width: "160px", textAlign: "right" }}>GAME CENTRE</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGames.map((g) => {
                    const isSelected = selectedGameId === g.id;
                    return (
                      <tr
                        key={g.id}
                        style={{
                          background: isSelected ? "rgba(255, 255, 255, 0.05)" : "transparent",
                          cursor: "pointer",
                        }}
                        onClick={() => {
                          if(data.schedulerOnly) return;
                          setSelectedGameId(g.id);
                          setTab("gamecentre");
                        }}
                      >
                        <td style={{ whiteSpace: "nowrap" }}>{new Date(g.starts_at).toLocaleDateString("en-CA",{timeZone:g.zone})} · {new Date(g.starts_at).toLocaleTimeString('en-CA', { timeZone:g.zone,hour12:false, hour: '2-digit', minute: '2-digit' })}</td>
                        <td><strong>{g.home_name}</strong> ({g.home_score ?? 0})</td>
                        <td><strong>{g.away_name}</strong> ({g.away_score ?? 0})</td>
                        <td style={{ color: "var(--muted)" }}>{g.rink_name}</td>
                        <td style={{ textAlign: "right" }}>
                          <span
                            className="badge"
                            style={{
                              fontSize: "9.5px",
                              background: g.status === "final" ? "rgba(16, 185, 129, 0.2)" : g.status === "in_progress" ? "rgba(239, 68, 68, 0.2)" : "rgba(255,255,255,0.08)",
                              color: g.status === "final" ? "#087548" : g.status === "in_progress" ? "#b42318" : "var(--muted)",
                            }}
                          >
                            {g.status.toUpperCase()}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            hidden={data.schedulerOnly}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedGameId(g.id);
                              setTab("gamecentre");
                            }}
                            className={`button button-sm ${isSelected ? "primary" : "button-outline"}`}
                            style={{ fontSize: "11px", padding: "4px 10px", whiteSpace: "nowrap" }}
                          >
                            Open Game centre
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredGames.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", padding: "30px", color: "var(--muted)" }}>
                        No games found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 6: Dedicated Game centre Screen */}
        {activeTab === "gamecentre" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {!activeSelectedGame ? (
              <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "36px", textAlign: "center", color: "var(--muted)" }}>
                No games scheduled yet. Add a fixture in the Schedule tab to open Game centre.
              </div>
            ) : (() => {
              const isMatchFinal = activeSelectedGame.status === "final";
              const isLocked = isMatchFinal || activeSelectedGame.status === "pending";
              const goalEvents = selectedGameEvents.filter((e) => e.event_kind === "goal");
              const homeSaves = activeSelectedGame.homeSaves ?? 0;
              const awaySaves = activeSelectedGame.awaySaves ?? 0;
              const homeGA = goalEvents.filter(e=>e.team_entry_id===activeSelectedGame.away_entry_id).length;
              const awayGA = goalEvents.filter(e=>e.team_entry_id===activeSelectedGame.home_entry_id).length;
              const homeShots = homeSaves + homeGA;
              const awayShots = awaySaves + awayGA;
              const homeSvPct = homeShots > 0 ? (homeSaves / homeShots).toFixed(3).replace(/^0/, "") : "N/A";
              const awaySvPct = awayShots > 0 ? (awaySaves / awayShots).toFixed(3).replace(/^0/, "") : "N/A";

              return (
                <div
                  id="game-centre-console"
                  style={{
                    background: "#ffffff",
                    border: `2px solid #155bc4`,
                    borderRadius: "14px",
                    padding: "22px",
                    scrollMarginTop: "24px",
                  }}
                >
                  {/* Header Controls & Game Selector Dropdown */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
                    <div>
                      <span style={{ fontSize: "11px", fontWeight: 800, color: "#155bc4", textTransform: "uppercase", letterSpacing: "1px" }}>
                        GAME CENTRE
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "4px" }}>
                        <select
                          value={activeSelectedGame.id}
                          onChange={(e) => setSelectedGameId(e.target.value)}
                          style={{
                            background: "#ffffff",
                            color: "#182433",
                            border: "1px solid #cbd5e1",
                            borderRadius: "8px",
                            padding: "6px 12px",
                            fontSize: "15px",
                            fontWeight: 800,
                            cursor: "pointer",
                          }}
                        >
                          {games.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.away_name} @ {g.home_name} ({new Date(g.starts_at).toLocaleDateString("en-CA",{timeZone:g.zone})})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                      {activeSelectedGame.status === "scheduled" && (
                        <button
                          type="button"
                          disabled={gameStatusPending}
                          onClick={() => handleStartGame(activeSelectedGame.id)}
                          className="button button-sm primary"
                          style={{ fontSize: "12px", padding: "7px 14px", fontWeight: 700 }}
                        >
                          Start Game
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setRecordEventTeamEntryId(activeSelectedGame.home_entry_id || teams[0]?.entry_id || "");
                          setRecordEventType("goal");
                          setRecordEventPlayerId("");
                          setRecordAssistOneId("");
                          setRecordAssistTwoId("");
                          setEventKey(crypto.randomUUID());
                          setRecordEventMsg(null);
                          setRecordEventPeriod(1);
                          setShowRecordPlayModal(true);
                        }}
                        disabled={isLocked || activeSelectedGame.status !== "in_progress"}
                        className="button button-sm primary"
                        style={{
                          fontSize: "12px",
                          padding: "7px 14px",
                          fontWeight: 700,
                          opacity: isLocked || activeSelectedGame.status !== "in_progress" ? 0.45 : 1,
                          cursor: isLocked || activeSelectedGame.status !== "in_progress" ? "not-allowed" : "pointer",
                        }}
                        title={
                          activeSelectedGame.status !== "in_progress"
                            ? "Click Start Game first so status is Live"
                            : "Record Play"
                        }
                      >
                        + Record Play
                      </button>

                      <Link className="button button-outline" href={"/schedule/"+activeSelectedGame.id+"/scorekeeping"}>
                        Game sheet
                      </Link>
                    </div>
                  </div>

                  {gameStatusMsg && (
                    <p style={{ fontSize: "12.5px", color: "#b42318", margin: "0 0 14px", fontWeight: 600 }}>
                      {gameStatusMsg}
                    </p>
                  )}

                  {/* Scoreboard Display */}
                  <div style={{ background: "#ffffff", padding: "18px 24px", borderRadius: "10px", border: "1px solid #dce3eb", marginBottom: "16px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "16px" }}>
                      <div style={{ flex: 1, minWidth: "180px" }}>
                        <span style={{ fontSize: "11px", color: "var(--muted)", textTransform: "uppercase" }}>AWAY TEAM</span>
                        <h4 style={{ margin: "2px 0 0", fontSize: "20px", fontWeight: 900 }}>{activeSelectedGame.away_name}</h4>
                        <span style={{ fontSize: "11px", color: "var(--muted)" }}>Saves: {awaySaves} · GA: {awayGA} ({awaySvPct})</span>
                      </div>

                      <div style={{ textAlign: "center", padding: "0 20px" }}>
                        <div style={{ fontSize: "32px", fontWeight: 900, color: "#155bc4", letterSpacing: "2px" }}>
                          {activeSelectedGame.away_score ?? 0} — {activeSelectedGame.home_score ?? 0}{activeSelectedGame.shootout && " SO"}
                        </div>
                        <span
                          className="badge"
                          style={{
                            fontSize: "10.5px",
                            marginTop: "4px",
                            background: activeSelectedGame.status === "final" ? "rgba(16, 185, 129, 0.2)" : activeSelectedGame.status === "in_progress" ? "rgba(239, 68, 68, 0.2)" : "rgba(255,255,255,0.08)",
                            color: activeSelectedGame.status === "final" ? "#087548" : activeSelectedGame.status === "in_progress" ? "#b42318" : "var(--muted)",
                          }}
                        >
                          {activeSelectedGame.status === "final" ? "FINAL · LOCKED" : activeSelectedGame.status === "in_progress" ? "LIVE · IN PROGRESS" : activeSelectedGame.status === "pending" ? "AWAITING REVIEW" : activeSelectedGame.status.toUpperCase()}
                        </span>
                      </div>

                      <div style={{ flex: 1, minWidth: "180px", textAlign: "right" }}>
                        <span style={{ fontSize: "11px", color: "var(--muted)", textTransform: "uppercase" }}>HOME TEAM</span>
                        <h4 style={{ margin: "2px 0 0", fontSize: "20px", fontWeight: 900 }}>{activeSelectedGame.home_name}</h4>
                        <span style={{ fontSize: "11px", color: "var(--muted)" }}>Saves: {homeSaves} · GA: {homeGA} ({homeSvPct})</span>
                      </div>
                    </div>
                  </div>

                  <div key={activeSelectedGame.id} className="result-review" style={{marginBottom:16}}>
                    {activeSelectedGame.status === "in_progress" &&
                      <SubmitGameResultForm gameId={activeSelectedGame.id} correction={Boolean(activeSelectedGame.correction)} playoffs={activeSelectedGame.stage==="playoffs"}/>}
                    {activeSelectedGame.shootout && <p>Shootout · Home {activeSelectedGame.shootout.home} – Away {activeSelectedGame.shootout.away}</p>}
                    {activeSelectedGame.status === "pending" && (activeSelectedGame.canReview
                      ? <ReviewGameResultForm gameId={activeSelectedGame.id}/>
                      : <p>Waiting for another commissioner or assigned referee to review the result.</p>)}
                    {isMatchFinal && <ReopenGameResultForm gameId={activeSelectedGame.id}/>}
                  </div>

                  {/* Skaters vs Goalies Isolated Performance Panels per Mark Meeting */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "14px" }}>
                    {/* Panel 1: Skater Goal Timeline */}
                    <div style={{ background: "#ffffff", borderRadius: "10px", border: "1px solid #dce3eb", padding: "14px 18px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                        <h5 style={{ margin: 0, fontSize: "13px", color: "#182433" }}>
                          Skater Goal Timeline ({goalEvents.length})
                        </h5>
                        <span style={{ fontSize: "11px", color: "var(--muted)" }}>Goals &amp; Assists</span>
                      </div>
                      {goalEvents.length > 0 ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                          {goalEvents.map((evt, idx) => {
                            const evtTeam = teams.find((t) => t.entry_id === evt.team_entry_id);
                            const evtPlayer = rosterPlayers.find((p) => p.playerId === evt.player_id);
                            return (
                              <div
                                key={evt.id || idx}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  padding: "8px 12px",
                                  background: "#ffffff",
                                  borderRadius: "6px",
                                  fontSize: "12px",
                                }}
                              >
                                <div>
                                  <strong style={{ color: "#155bc4" }}>P{evt.period} GOAL</strong>
                                  <span style={{ marginLeft: "8px", color: "#182433" }}>
                                    {evtPlayer?.playerName || "Unassisted"}
                                  </span>
                                  <span style={{ marginLeft: "6px", color: "var(--muted)", fontSize: "11px" }}>
                                    ({evtTeam?.name || "Team"})
                                  </span>
                                </div>
                                <span style={{ color: "var(--muted)", fontSize: "11px" }}>
                                <span title={`Recorded at ${new Date(evt.recorded_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}>
                                  P{evt.period || 1}{" "}
                                  {String(Math.floor((evt.clock_seconds_remaining ?? 0) / 60)).padStart(2, "0")}:
                                  {String((evt.clock_seconds_remaining ?? 0) % 60).padStart(2, "0")}
                                </span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p style={{ margin: 0, fontSize: "12px", color: "var(--muted)" }}>
                          No skater goals logged. Click "+ Record Play" to log scoring.
                        </p>
                      )}
                    </div>

                    {/* Panel 2: Goalie Save Performance */}
                    <div style={{ background: "#ffffff", borderRadius: "10px", border: "1px solid #dce3eb", padding: "14px 18px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                        <h5 style={{ margin: 0, fontSize: "13px", color: "#182433" }}>
                          Goalie Performance &amp; Saves ({homeSaves + awaySaves})
                        </h5>
                        <span style={{ fontSize: "11px", color: "var(--muted)" }}>SV% &amp; Shots Faced</span>
                      </div>
                      <table className="table" style={{ width: "100%", margin: 0, fontSize: "11.5px" }}>
                        <thead>
                          <tr>
                            <th>TEAM</th>
                            <th style={{ textAlign: "center" }}>SAVES</th>
                            <th style={{ textAlign: "center" }}>GA</th>
                            <th style={{ textAlign: "center" }}>SHOTS</th>
                            <th style={{ textAlign: "right" }}>SV%</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td><strong>{activeSelectedGame.away_name}</strong> (Away)</td>
                            <td style={{ textAlign: "center", color: "#155bc4", fontWeight: 700 }}>{awaySaves}</td>
                            <td style={{ textAlign: "center" }}>{awayGA}</td>
                            <td style={{ textAlign: "center" }}>{awayShots}</td>
                            <td style={{ textAlign: "right", fontWeight: 700, color: "#087548" }}>{awaySvPct}</td>
                          </tr>
                          <tr>
                            <td><strong>{activeSelectedGame.home_name}</strong> (Home)</td>
                            <td style={{ textAlign: "center", color: "#155bc4", fontWeight: 700 }}>{homeSaves}</td>
                            <td style={{ textAlign: "center" }}>{homeGA}</td>
                            <td style={{ textAlign: "center" }}>{homeShots}</td>
                            <td style={{ textAlign: "right", fontWeight: 700, color: "#087548" }}>{homeSvPct}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Upload Highlights / Video Clips inside Back-End Game centre */}
                  <div style={{ marginTop: "20px" }}>
                    <TheScoreClipsCarousel
                      gameId={activeSelectedGame.id}
                      homeTeam={activeSelectedGame.home_name}
                      awayTeam={activeSelectedGame.away_name}
                      allowUpload={true}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* Tab 6: Settings (Top Right Access per Video 1) */}
        {activeTab === "settings" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <section className="panel">
              <h3>Arenas &amp; Rinks</h3>
              {data.rinkError && <p role="alert">Unable to load rinks. Check your league assignment.</p>}
              {venues.map(v=><p key={v.id}>{v.name} · {v.time_zone} · {rinks.filter(r=>r.venue_id===v.id).map(r=>r.name).join(", ")}</p>)}
              <ArenaForm leagueId={league.id} venues={venues}/>
            </section>
            {data.sandbox && <section className="panel"><h3>Test inbox</h3>
              {registrations.map(r=><p key={r.id}><button type="button" className="button" onClick={async()=>setWaiverMessage(await simulateWaiverAction(league.id,r.seasonId,r.id))}>
                Simulate waiver · {r.playerName} · {seasons.find(s=>s.id===r.seasonId)?.name}</button></p>)}
              <p role="status">{waiverMessage}</p>
              {data.inbox.map((mail,i)=><p key={i}>{mail.recipient} · {mail.subject} · {new Date(mail.created_at).toLocaleString()}</p>)}
            </section>}
            {/* Branding Color Picker */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "20px" }}>
              <h3 style={{ margin: "0 0 4px", fontSize: "16px" }}>Brand colour</h3>
              <p style={{ margin: "0 0 16px", fontSize: "12.5px", color: "var(--muted)" }}>
                Choose the brand accent color for your public league website (e.g. Wave Blue, Orange, Neon Lime).
              </p>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "14px" }}>
                {BRAND_COLOR_PRESETS.map((preset) => {
                  const isSelected = primaryColor.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => handleSaveBranding(preset.hex)}
                      disabled={isBrandingPending}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        background: isSelected ? "rgba(255,255,255,0.12)" : "#ffffff",
                        border: isSelected ? `2px solid ${preset.hex}` : "1px solid #cbd5e1",
                        color: "#182433",
                        cursor: "pointer",
                        fontSize: "12.5px",
                        fontWeight: isSelected ? 800 : 500,
                      }}
                    >
                      <span
                        style={{
                          width: "14px",
                          height: "14px",
                          borderRadius: "50%",
                          background: preset.hex,
                          display: "inline-block",
                        }}
                      />
                      <span>{preset.name}</span>
                    </button>
                  );
                })}
              </div>

              {brandingMsg && (
                <p style={{ margin: 0, fontSize: "12px", color: "#087548", fontWeight: 600 }}>
                  ✓ {brandingMsg}
                </p>
              )}
            </div>

            {/* Custom Domain Settings */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "20px" }}>
              <h3 style={{ margin: "0 0 4px", fontSize: "16px" }}>Domains</h3>
              <p style={{ margin: "0 0 14px", fontSize: "12.5px", color: "var(--muted)" }}>
                Primary domain · {data.primaryHost} ({data.verified?"verified":"pending verification"})<br/>
                Fallback domain · {data.fallbackHost}<br/>
                Proposed domain
              </p>
              <form onSubmit={handleSaveDomain} style={{ display: "flex", gap: "10px", maxWidth: "500px" }}>
                <input
                  type="text"
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="e.g. wavehockey.com"
                  style={{
                    flex: 1,
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    borderRadius: "8px",
                    padding: "8px 12px",
                    color: "#182433",
                    fontSize: "13px",
                  }}
                />
                <button
                  type="submit"
                  disabled={isDomainPending}
                  className="button button-sm primary"
                  style={{ padding: "8px 16px", fontSize: "12.5px", fontWeight: 700 }}
                >
                  {isDomainPending ? "Saving…" : "Save proposal"}
                </button>
              </form>
              {domainMsg && (
                <p style={{ margin: "8px 0 0", fontSize: "12px", color: domainMsg.type === "success" ? "#087548" : "#b42318" }}>
                  {domainMsg.text}
                </p>
              )}
            </div>

            {/* Staff & Governance Management */}
            <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "20px" }}>
              <h3 style={{ margin: "0 0 4px", fontSize: "16px" }}>League Officials &amp; Staff</h3>
              <p style={{ margin: "0 0 14px", fontSize: "12.5px", color: "var(--muted)" }}>
                Commissioner · {data.commissioner}<br/>
                {data.platformAccess ? "Your access is inherited from the platform." : "Your access is assigned by the league."}
                {data.staffError && <strong role="alert"> Staff could not be loaded. Check league permissions.</strong>}
              </p>
              <form onSubmit={handleAddStaff} style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px" }}>
                <input
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="official@example.com"
                  required
                  style={{
                    minWidth: "240px",
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    borderRadius: "8px",
                    padding: "8px 12px",
                    color: "#182433",
                    fontSize: "13px",
                  }}
                />
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value)}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    borderRadius: "8px",
                    padding: "8px 12px",
                    color: "#182433",
                    fontSize: "13px",
                  }}
                >
                  <option value="commissioner">Commissioner</option>
                  <option value="referee">Referee</option>
                  <option value="timekeeper">Timekeeper</option>
                </select>
                <button
                  type="submit"
                  disabled={isStaffPending}
                  className="button button-sm primary"
                  style={{ padding: "8px 16px", fontSize: "12.5px", fontWeight: 700 }}
                >
                  {isStaffPending ? "Adding…" : "Assign Staff"}
                </button>
              </form>

              {staffMsg && (
                <p style={{ margin: "0 0 12px", fontSize: "12px", color: staffMsg.type === "success" ? "#087548" : "#b42318" }}>
                  {staffMsg.text}
                </p>
              )}

              <div style={{ borderTop: "1px solid #dce3eb", paddingTop: "12px" }}>
                <span style={{ fontSize: "12px", color: "var(--muted)", display: "block", marginBottom: "8px" }}>
                  Staff
                </span>
                {staff.map((s) => (
                  <div
                    key={`${s.user_id}-${s.role}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 12px",
                      background: "#ffffff",
                      borderRadius: "6px",
                      marginBottom: "6px",
                    }}
                  >
                    <div>
                      <span style={{ fontSize: "13px", fontWeight: 600 }}>{s.email}</span>
                      <span className="badge" style={{ marginLeft: "8px", fontSize: "10px" }}>{s.role}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveStaff(s.user_id, s.role)}
                      disabled={isStaffPending}
                      style={{ background: "none", border: "none", color: "#b42318", cursor: "pointer", fontSize: "12px" }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Standings Rules & Tiebreakers */}
            {settings && (
              <div style={{ background: "#ffffff", border: "1px solid #dce3eb", borderRadius: "12px", padding: "20px" }}>
                <h3 style={{ margin: "0 0 4px", fontSize: "16px" }}>Competition Rules &amp; Overtime Settings</h3>
                <SeasonSettingsForm
                  seasonId={settings.season_id || seasons[0]?.id || ""}
                  settings={settings}
                  canManage={true}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* MODAL 1: Add Season Modal */}
      {showAddSeasonModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "420px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>+ Add New Season</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Create a new competition session (e.g. Winter 2026, Summer 2027).
            </p>
            <form onSubmit={handleCreateSeason}>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Season Name</span>
                <input
                  type="text"
                  value={newSeasonName}
                  onChange={(e) => setNewSeasonName(e.target.value)}
                  placeholder="e.g. Winter 2026"
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              {seasonActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{seasonActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowAddSeasonModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={seasonActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {seasonActionPending ? "Saving…" : "Create Season"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Edit Season Modal (Drill-down per Video 1) */}
      {editingSeason && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "420px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Edit Season</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Update the name for this competition session.
            </p>
            <form onSubmit={handleUpdateSeason}>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Season Name</span>
                <input
                  type="text"
                  value={editingSeason.name}
                  onChange={(e) => setEditingSeason({ ...editingSeason, name: e.target.value })}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              {seasonActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{seasonActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setEditingSeason(null)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={seasonActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {seasonActionPending ? "Updating…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Add Division Modal */}
      {showAddDivisionModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "420px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>+ Add New Division</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Create a flight or tier (e.g. Premier, Division B, Masters).
            </p>
            <form onSubmit={handleCreateDivision}>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Division Name</span>
                <input
                  type="text"
                  value={newDivisionName}
                  onChange={(e) => setNewDivisionName(e.target.value)}
                  placeholder="e.g. Premier Flight"
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Season</span>
                <select
                  value={newDivisionSeasonId}
                  onChange={(e) => setNewDivisionSeasonId(e.target.value)}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              {divisionActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{divisionActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowAddDivisionModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={divisionActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {divisionActionPending ? "Saving…" : "Create Division"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Edit Division Modal (Drill-down per Video 1) */}
      {editingDivision && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "420px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Edit Division</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Update division name or reassign to another season.
            </p>
            <form onSubmit={handleUpdateDivision}>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Division Name</span>
                <input
                  type="text"
                  value={editingDivision.name}
                  onChange={(e) => setEditingDivision({ ...editingDivision, name: e.target.value })}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Season</span>
                <select
                  value={editingDivision.season_id}
                  onChange={(e) => setEditingDivision({ ...editingDivision, season_id: e.target.value })}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              {divisionActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{divisionActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setEditingDivision(null)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={divisionActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {divisionActionPending ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: Add Team Modal */}
      {showAddTeamModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "420px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Add team</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Register a team into an active division.
            </p>
            <form onSubmit={handleCreateTeam}>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Team Name</span>
                <input
                  type="text"
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="e.g. Northern Wolves"
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Assigned Division</span>
                <select
                  value={newTeamDivisionId}
                  onChange={(e) => setNewTeamDivisionId(e.target.value)}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  {divisions.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.season_name})</option>
                  ))}
                </select>
              </label>
              {!newTeamDivisionId && <p role="alert">Create a division before adding a team.</p>}
              {teamActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{teamActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowAddTeamModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={teamActionPending || !newTeamDivisionId} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {teamActionPending ? "Saving…" : "Add Team"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: Edit Team & Payment Settings Modal */}
      {editTeamModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "480px", width: "100%", maxHeight: "90vh", overflowY: "auto" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Edit Team &amp; Billing Settings</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Update team details, payment method, fees, and GoHighLevel invoicing.
            </p>
            <form onSubmit={handleUpdateTeam}>
              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Team Name</span>
                <input
                  type="text"
                  value={editTeamModal.name}
                  onChange={(e) => setEditTeamModal({ ...editTeamModal, name: e.target.value })}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Division</span>
                <select
                  value={editTeamModal.divisionId}
                  onChange={(e) => setEditTeamModal({ ...editTeamModal, divisionId: e.target.value })}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  {divisions.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.season_name})</option>
                  ))}
                </select>
              </label>

              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Payment Method</span>
                <select
                  value={editTeamModal.paymentMethod}
                  onChange={(e) => setEditTeamModal({ ...editTeamModal, paymentMethod: e.target.value as "team_manager" | "players" })}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  <option value="team_manager">Team Manager Pays</option>
                  <option value="players">Players Pay Individually</option>
                </select>
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Team fee <small>CAD</small></span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="5000.00"
                    value={editTeamModal.teamFeeDollars}
                    onChange={(e) => setEditTeamModal({ ...editTeamModal, teamFeeDollars: e.target.value })}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  />
                </label>
                {editTeamModal.paymentMethod === "players" ? (
                  <label>
                    <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Player fee (CAD)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="500.00"
                      value={editTeamModal.playerFeeDollars}
                      onChange={(e) => setEditTeamModal({ ...editTeamModal, playerFeeDollars: e.target.value })}
                      style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                    />
                  </label>
                ) : (
                  <PaymentHistory league={league.id} entry={editTeamModal.entryId} receipts={data.receipts} sandbox={data.sandbox}/>
                )}
              </div>

              {editTeamModal.paymentMethod === "team_manager" && (
                <>
                  <label style={{ display: "block", marginBottom: "12px" }}>
                    <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Billing email</span>
                    <input
                      type="email"
                      placeholder="captain@team.com"
                      required={editTeamModal.createGhlInvoiceNow}
                      value={editTeamModal.managerEmail}
                      onChange={(e) => setEditTeamModal({ ...editTeamModal, managerEmail: e.target.value })}
                      style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                    />
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px", fontSize: "12px", color: "var(--text)", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      disabled={data.sandbox} checked={editTeamModal.createGhlInvoiceNow}
                      onChange={(e) => setEditTeamModal({ ...editTeamModal, createGhlInvoiceNow: e.target.checked })}
                    />
                    <span>Create invoice</span>
                    {editTeamModal.createGhlInvoiceNow && <strong>GoHighLevel · {editTeamModal.managerEmail || "Enter a billing email"} · {cad(Math.round(Number(editTeamModal.teamFeeDollars)*100))}</strong>}
                  </label>
                </>
              )}

              {teamActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{teamActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setEditTeamModal(null)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={teamActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {teamActionPending ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6b: Edit Player Modal (Rosters Tab) */}
      {editPlayerModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "460px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Edit Player Details</h3>
            <form onSubmit={handleUpdatePlayer}>
              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Player Full Name</span>
                <input
                  type="text"
                  value={editPlayerModal.name}
                  onChange={(e) => setEditPlayerModal({ ...editPlayerModal, name: e.target.value })}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Email</span><span className="field-help">Optional. Links an existing account.</span>
                <input
                  type="email"
                  value={editPlayerModal.email}
                  onChange={(e) => setEditPlayerModal({ ...editPlayerModal, email: e.target.value })}
                  placeholder="player@example.com"
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Number</span>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={editPlayerModal.jersey}
                    onChange={(e) => setEditPlayerModal({ ...editPlayerModal, jersey: e.target.value })}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  />
                </label>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Position</span>
                  <select
                    value={editPlayerModal.position}
                    onChange={(e) => setEditPlayerModal({ ...editPlayerModal, position: e.target.value })}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    <option value="F">Forward</option>
                    <option value="C">Centre</option>
                    <option value="LW">Left Wing</option>
                    <option value="RW">Right Wing</option>
                    <option value="D">Defence</option>
                    <option value="G">Goalie</option>
                  </select>
                </label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "14px" }}>
                {teams.find(t=>t.entry_id===editPlayerModal.teamEntryId)?.paymentMethod==="players" && <PaymentHistory league={league.id} entry={editPlayerModal.teamEntryId} player={editPlayerModal.playerId} receipts={data.receipts} sandbox={data.sandbox}/>}
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Roster Status</span>
                  <select
                    value={editPlayerModal.status}
                    onChange={(e) => setEditPlayerModal({ ...editPlayerModal, status: e.target.value as "active" | "inactive" })}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>
              </div>
              {playerActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{playerActionMsg}</p>
              )}
              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setEditPlayerModal(null)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={playerActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {playerActionPending ? "Saving…" : "Save Player"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 7: Add Player Modal (Rosters Tab per Video 1) */}
      {showAddPlayerModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "440px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Add player</h3>
            <form onSubmit={handleCreatePlayer}>
              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Player Full Name</span>
                <input
                  type="text"
                  value={newPlayerName}
                  onChange={(e) => setNewPlayerName(e.target.value)}
                  placeholder="e.g. Connor Bedard"
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>

              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Assigned Team</span>
                <select
                  value={newPlayerTeamEntryId}
                  onChange={(e) => setNewPlayerTeamEntryId(e.target.value)}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  {teams.map((t) => (
                    <option key={t.entry_id} value={t.entry_id}>{t.name} ({t.division_name})</option>
                  ))}
                </select>
              </label>

              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Email</span><span className="field-help">Optional. Links an existing account.</span>
                <input
                  type="email"
                  value={newPlayerEmail}
                  onChange={(e) => setNewPlayerEmail(e.target.value)}
                  placeholder="athlete@example.com"
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Number</span>
                  <input
                    type="number"
                    value={newPlayerJersey}
                    onChange={(e) => setNewPlayerJersey(e.target.value)}
                    placeholder="e.g. 97"
                    min="0"
                    max="99"
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  />
                </label>

                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Position</span>
                  <select
                    value={newPlayerPosition}
                    onChange={(e) => setNewPlayerPosition(e.target.value)}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    <option value="F">Forward</option>
                    <option value="D">Defence</option>
                    <option value="G">Goalie</option>
                  </select>
                </label>
              </div>

              <p style={{ fontSize: "11.5px", color: "var(--muted)", margin: "0 0 14px", lineHeight: 1.5 }}>
                Creates an unclaimed roster entry. Eligibility is calculated automatically from waiver, payment, and suspension status.
              </p>

              {playerActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{playerActionMsg}</p>
              )}

              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowAddPlayerModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={playerActionPending} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {playerActionPending ? "Adding…" : "Add to Roster"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 8: Add Game Modal */}
      {showAddGameModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "14px", padding: "24px", maxWidth: "440px", width: "100%" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "16px" }}>Add game</h3>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              {league.name}
            </p>
            <form onSubmit={handleCreateGame}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Home Team</span>
                  <select
                    value={gameHomeEntry}
                    onChange={(e) => setGameHomeEntry(e.target.value)}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    {teams.map((t) => (
                      <option key={t.entry_id} value={t.entry_id}>{t.name} · {t.season_name} · {t.division_name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Away Team</span>
                  <select
                    value={gameAwayEntry}
                    onChange={(e) => setGameAwayEntry(e.target.value)}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    {teams.map((t) => (
                      <option key={t.entry_id} value={t.entry_id}>{t.name} · {t.season_name} · {t.division_name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Date &amp; Start Time</span>
                <input
                  type="datetime-local"
                  value={gameStartsAt}
                  onChange={(e) => setGameStartsAt(e.target.value)}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                />
              </label>

              {rinks.length > 0 && (
                <label style={{ display: "block", marginBottom: "14px" }}>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Rink / Venue</span>
                  <select
                    value={gameRinkId}
                    onChange={(e) => setGameRinkId(e.target.value)}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    {rinks.map((r) => (
                      <option key={r.id} value={r.id}>{venues.find(v=>v.id===r.venue_id)?.name} · {r.name}</option>
                    ))}
                  </select>
                </label>
              )}

              <div className="league-fields">
                <span>{home?.season_name} · {home?.division_name} · {gameVenue?.time_zone}</span>
                <label>Duration (minutes)<input required type="number" min="15" max="360" value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label>
                <label>Competition stage<select value={stage} onChange={e=>setStage(e.target.value==="regular"?"regular":"playoffs")}>
                  <option value="regular">Regular season</option><option value="playoffs">Playoffs</option>
                </select></label>
              </div>
              {!gameVenue && <p role="alert">{data.rinkError?"Could not read rinks. Check league access.":"Create a rink in Settings under Arenas & Rinks."}</p>}
              {gameActionMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{gameActionMsg}</p>
              )}

              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowAddGameModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={gameActionPending || !gameVenue} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {gameActionPending ? "Scheduling…" : "Save game"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 9: Record Play / Event Modal per Video 2 & Mark Meeting */}
      {showRecordPlayModal && activeSelectedGame && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: `2px solid #155bc4`, borderRadius: "14px", padding: "24px", maxWidth: "480px", width: "100%" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <h3 style={{ margin: 0, fontSize: "17px" }}>+ Record Play</h3>
              {activeSelectedGame.status === "in_progress" && (
                <span className="badge" style={{ fontSize: "11px", background: "#155bc4", color: "#fff", fontWeight: 800 }}>LIVE</span>
              )}
            </div>
            <p style={{ margin: "0 0 16px", fontSize: "12.5px", color: "var(--muted)" }}>
              {activeSelectedGame.away_name} @ {activeSelectedGame.home_name}
            </p>

            {/* Event Category Selector: Skater Goal vs Goalie Save vs Penalty */}
            <div style={{ display: "flex", gap: "8px", marginBottom: "16px" }}>
              <button
                type="button"
                onClick={() => setRecordEventType("goal")}
                style={{
                  flex: 1,
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "none",
                  background: recordEventType === "goal" ? "#155bc4" : "#ffffff",
                  color: recordEventType === "goal" ? "#ffffff" : "#182433",
                  fontWeight: 700,
                  fontSize: "12px",
                  cursor: "pointer",
                }}
              >
                Goal
              </button>
              <Link className="button" href={"/schedule/"+activeSelectedGame.id+"/scorekeeping#shots"}>Shots and saves</Link>
              <button
                type="button"
                onClick={() => setRecordEventType("penalty")}
                style={{
                  flex: 1,
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "none",
                  background: recordEventType === "penalty" ? "#155bc4" : "#ffffff",
                  color: recordEventType === "penalty" ? "#ffffff" : "#182433",
                  fontWeight: 700,
                  fontSize: "12px",
                  cursor: "pointer",
                }}
              >
                Penalty
              </button>
            </div>

            <form className="play-entry" onSubmit={handleRecordPlay}>
              <label style={{ display: "block", marginBottom: "12px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>
                  {recordEventType === "goal" ? "Scoring Team" : "Penalized Team"}
                </span>
                <select
                  value={recordEventTeamEntryId}
                  onChange={(e) => {
                    setRecordEventTeamEntryId(e.target.value);
                    setRecordEventPlayerId("");
                    setRecordAssistOneId("");
                    setRecordAssistTwoId("");
                                }}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  <option value={activeSelectedGame.home_entry_id}>HOME: {activeSelectedGame.home_name}</option>
                  <option value={activeSelectedGame.away_entry_id}>AWAY: {activeSelectedGame.away_name}</option>
                </select>
              </label>

              {recordEventType === "goal" ? (
                <>
                  <label style={{ display: "block", marginBottom: "12px" }}>
                    <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Goal Scorer (Player)</span>
                    <select
                      required value={recordEventPlayerId}
                      onChange={(e) => setRecordEventPlayerId(e.target.value)}
                      style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                    >
                      <option value="" disabled>Choose a scorer</option>
                      {(recordEventTeamEntryId === activeSelectedGame.home_entry_id ? homeTeamPlayers : awayTeamPlayers).map((p) => (
                        <option key={p.playerId} value={p.playerId}>
                          #{p.jerseyNumber || "0"} {p.playerName} ({p.position})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                    <label>
                      <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Assist 1 (Optional)</span>
                      <select
                        value={recordAssistOneId}
                        onChange={(e) => setRecordAssistOneId(e.target.value)}
                        style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 10px", color: "#182433", fontSize: "12.5px" }}
                      >
                        <option value="">None</option>
                        {(recordEventTeamEntryId === activeSelectedGame.home_entry_id ? homeTeamPlayers : awayTeamPlayers).map((p) => (
                          <option key={p.playerId} value={p.playerId}>
                            #{p.jerseyNumber || "0"} {p.playerName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Assist 2 (Optional)</span>
                      <select
                        value={recordAssistTwoId}
                        onChange={(e) => setRecordAssistTwoId(e.target.value)}
                        style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 10px", color: "#182433", fontSize: "12.5px" }}
                      >
                        <option value="">None</option>
                        {(recordEventTeamEntryId === activeSelectedGame.home_entry_id ? homeTeamPlayers : awayTeamPlayers).map((p) => (
                          <option key={p.playerId} value={p.playerId}>
                            #{p.jerseyNumber || "0"} {p.playerName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "10px", marginBottom: "12px" }}>
                  <label>
                    <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Penalized Player</span>
                    <select
                      required value={recordEventPlayerId}
                      onChange={(e) => setRecordEventPlayerId(e.target.value)}
                      style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 10px", color: "#182433", fontSize: "12.5px" }}
                    >
                      <option value="">Team Bench / Unknown</option>
                      {(recordEventTeamEntryId === activeSelectedGame.home_entry_id ? homeTeamPlayers : awayTeamPlayers).map((p) => (
                        <option key={p.playerId} value={p.playerId}>
                          #{p.jerseyNumber || "0"} {p.playerName} ({p.position})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Minutes</span>
                    <select
                      value={recordPenaltyMinutes}
                      onChange={(e) => setRecordPenaltyMinutes(parseInt(e.target.value, 10))}
                      style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 10px", color: "#182433", fontSize: "12.5px" }}
                    >
                      <option value={2}>2 min (Minor)</option>
                      <option value={4}>4 min (Double)</option>
                      <option value={5}>5 min (Major)</option>
                      <option value={10}>10 min (Misc.)</option>
                    </select>
                  </label>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "14px" }}>
                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Period</span>
                  <select
                    value={recordEventPeriod}
                    onChange={(e) => setRecordEventPeriod(parseInt(e.target.value, 10))}
                    style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                  >
                    {Array.from({length:regulationPeriods},(_,i)=><option key={i} value={i+1}>Period {i+1}</option>)}
                    {activeSelectedGame.stage==="playoffs" && regulationPeriods<10 &&
                      <option value={regulationPeriods+1}>Overtime · 3-on-3</option>}
                  </select>
                </label>

                <label>
                  <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Time remaining (MM:SS)</span>
                  <input name="clock" key={recordEventPeriod} required pattern="[0-9]{1,2}:[0-5][0-9]"
                    defaultValue={String(recordEventPeriod>regulationPeriods ? 5 : activeSelectedGame.periodMinutes ?? 20).padStart(2,"0")+":00"}
                    style={{width:"100%",border:"1px solid #cbd5e1",padding:"8px",borderRadius:8}}/>
                </label>
              </div>

              {recordEventMsg && (
                <p style={{ fontSize: "12px", color: "#b42318", margin: "0 0 12px" }}>{recordEventMsg}</p>
              )}

              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowRecordPlayModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={recordEventPending || activeSelectedGame.status!=="in_progress"} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {recordEventPending ? "Recording…" : recordEventType === "goal" ? "Save Goal Event" : "Save penalty"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 10: Bulk Team & Roster Importer Modal per Mark Meeting */}
      {showBulkRosterModal && (
        <div data-modal role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "20px" }}>
          <div style={{ background: "#ffffff", border: `2px solid #155bc4`, borderRadius: "14px", padding: "24px", maxWidth: "620px", width: "100%", maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <h3 style={{ margin: 0, fontSize: "17px" }}>Import roster</h3>
              <button type="button" onClick={() => setShowBulkRosterModal(false)} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: "16px" }}>Close</button>
            </div>
            <p style={{ margin: "0 0 16px", fontSize: "12px", color: "var(--muted)" }}>
              Upload or paste CSV entries to quickly register clubs and assign athlete rosters in one operation.
              Expected format: <code>Team Name, Player Name, Jersey, Position, Email</code>
            </p>

            <form onSubmit={handleBulkImport}>
              <label style={{ display: "block", marginBottom: "14px" }}>
                <span style={{ display: "block", fontSize: "12px", marginBottom: "6px" }}>Target Division</span>
                <select
                  value={bulkRosterDivisionId}
                  onChange={(e) => setBulkRosterDivisionId(e.target.value)}
                  required
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px 12px", color: "#182433", fontSize: "13px" }}
                >
                  {divisions.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.season_name})</option>
                  ))}
                </select>
              </label>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>CSV Data (Paste Rows)</span>
                <button
                  type="button"
                  onClick={() => {
                    setBulkRosterCsv(`Northline HC, Alex Ovechkin, 8, F, ovechkin@example.com
Northline HC, John Carlson, 74, D, carlson@example.com
Northline HC, Charlie Lindgren, 79, G, lindgren@example.com
Harbour Wolves, Sidney Crosby, 87, F, crosby@example.com
Harbour Wolves, Kris Letang, 58, D, letang@example.com
Harbour Wolves, Tristan Jarry, 35, G, jarry@example.com`);
                  }}
                  style={{ background: "none", border: "none", color: "#155bc4", cursor: "pointer", fontSize: "11.5px", textDecoration: "underline" }}
                >
                  Load Sample Template
                </button>
              </div>

              <textarea
                value={bulkRosterCsv}
                onChange={(e) => setBulkRosterCsv(e.target.value)}
                placeholder="Team Name, Player Name, Jersey, Position, Email&#10;e.g. Northline HC, Connor McDavid, 97, F, mcdavid@example.com"
                rows={8}
                required
                style={{ width: "100%", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 12px", color: "#182433", fontSize: "12.5px", fontFamily: "monospace", resize: "vertical", boxSizing: "border-box" }}
              />

              {!bulkRosterDivisionId && <p role="alert">Create a division before importing a roster.</p>}
              <p aria-live="polite">{preview.teamCount} {preview.teamCount===1?"team":"teams"} · {preview.rows.length} {preview.rows.length===1?"player":"players"}</p>
              {preview.errors.map(msg=><p role="alert" key={msg}>{msg}</p>)}
              {bulkRosterMsg && (
                <p style={{ fontSize: "12.5px", color: bulkRosterMsg.success ? "#087548" : "#b42318", margin: "10px 0", fontWeight: 600 }}>
                  {bulkRosterMsg.text}
                </p>
              )}

              <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "14px" }}>
                <button type="button" onClick={() => setShowBulkRosterModal(false)} className="button button-outline" style={{ fontSize: "12px" }}>
                  Cancel
                </button>
                <button type="submit" disabled={bulkRosterPending || !bulkRosterDivisionId || !preview.rows.length || !!preview.errors.length} className="button primary" style={{ fontSize: "12px", fontWeight: 700 }}>
                  {bulkRosterPending ? "Importing Roster Data…" : "Import roster"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
