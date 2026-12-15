"use client";

import { useEffect, useState } from "react";

export function GameFanPredictions({
  gameId,
  awayName,
  homeName,
}: {
  gameId: string;
  awayName: string;
  homeName: string;
}) {
  const [pick, setPick] = useState<"away" | "home" | null>(null);
  const storageKey = `plaionn_pick_${gameId}`;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "away" || saved === "home") setPick(saved);
    } catch {}
  }, [storageKey]);

  const vote = (side: "away" | "home") => {
    setPick(side);
    try {
      localStorage.setItem(storageKey, side);
    } catch {}
  };

  return (
    <section className="panel" style={{ marginBottom: "24px" }}>
      <div className="section-heading" style={{ margin: "0 0 12px" }}>
        <h2 style={{ margin: 0, fontSize: "16px" }}>Fan Predictions</h2>
        <span style={{ fontSize: "12px", color: "var(--muted)" }}>Non-monetary fan vote</span>
      </div>
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => vote("away")}
          className={`button ${pick === "away" ? "primary" : "button-outline"}`}
          style={{ flex: 1, minWidth: "160px", justifyContent: "center", fontWeight: 700 }}
        >
          {pick === "away" ? "✓ " : ""}{awayName}
        </button>
        <button
          type="button"
          onClick={() => vote("home")}
          className={`button ${pick === "home" ? "primary" : "button-outline"}`}
          style={{ flex: 1, minWidth: "160px", justifyContent: "center", fontWeight: 700 }}
        >
          {pick === "home" ? "✓ " : ""}{homeName}
        </button>
      </div>
    </section>
  );
}
