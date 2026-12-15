"use client";

import { useEffect, useState } from "react";

interface SavedTeam {
  entryId: string;
  teamName: string;
}

const STORAGE_KEY = "plaionn_my_teams";

export function MyTeamButton({
  entryId,
  teamName,
}: {
  entryId: string;
  teamName: string;
}) {
  const [followed, setFollowed] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const list: SavedTeam[] = raw ? JSON.parse(raw) : [];
      setFollowed(list.some((t) => t.entryId === entryId));
    } catch {}
  }, [entryId]);

  const toggle = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const list: SavedTeam[] = raw ? JSON.parse(raw) : [];
      const exists = list.some((t) => t.entryId === entryId);
      const next = exists
        ? list.filter((t) => t.entryId !== entryId)
        : [{ entryId, teamName }, ...list];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setFollowed(!exists);
      window.dispatchEvent(new Event("plaionn-my-team-changed"));
    } catch {}
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className={`button ${followed ? "primary" : "button-outline"}`}
      style={{ fontSize: "12.5px", fontWeight: 700 }}
    >
      {followed ? "★ My Team" : "☆ Set as My Team"}
    </button>
  );
}
