import Link from "next/link";
import { getLeagueData } from "@/lib/league";
import { getLeagueContext } from "@/lib/supabase/session";
import { PlayoffBracketView } from "@/components/playoff-bracket";
import type { PlayoffTournamentDetails } from "@/lib/playoffs-schema";

export const dynamic = "force-dynamic";

export default async function PlayoffsPage({
  searchParams,
}: {
  searchParams: Promise<{ season?: string; division?: string }>;
}) {
  const [{ season: requestedSeason, division: requestedDivision }, data] =
    await Promise.all([searchParams, getLeagueData()]);

  const selectedSeason =
    data.seasons.find((s) => s.id === requestedSeason) ?? data.seasons[0];

  if (!selectedSeason) {
    return (
      <main id="main" className="public-portal-container">
        <div className="page-heading">
          <div>
            <p className="eyebrow">POSTSEASON</p>
            <h1>Playoff Brackets</h1>
            <p>{data.league.name}</p>
          </div>
          <Link className="button" href="/schedule">
            Schedule
          </Link>
        </div>
        <section className="panel empty">
          <h2>No season found.</h2>
          <p>
            {data.user
              ? "Create a season and divisions in League HQ to set up playoff brackets."
              : "Playoff brackets will be available once the season is announced."}
          </p>
        </section>
      </main>
    );
  }

  const seasonDivisions = data.divisions.filter(
    (d) => d.season_id === selectedSeason.id
  );

  const selectedDivision =
    seasonDivisions.find((d) => d.id === requestedDivision) ?? seasonDivisions[0];

  const { supabase, canManage } = await getLeagueContext();

  let tournament: PlayoffTournamentDetails | null = null;

  if (selectedDivision) {
    const { data: bracketData, error } = await supabase.rpc(
      "get_division_playoff_bracket",
      { target_division: selectedDivision.id }
    );

    if (!error && bracketData && bracketData.length > 0) {
      tournament = bracketData[0] as PlayoffTournamentDetails;
    }
  }

  return (
    <main id="main" className="public-portal-container">
      <div className="page-heading">
        <div>
          <p className="eyebrow">POSTSEASON CHAMPIONSHIP</p>
          <h1>Playoffs</h1>
          <p>{data.league.name} · Elimination &amp; Championship Series</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Link className="button" href="/standings">
            Standings
          </Link>
          <Link className="button" href="/schedule">
            Schedule
          </Link>
        </div>
      </div>

      <section className="panel" style={{ marginBottom: "24px" }}>
        <form action="/playoffs" method="get" className="filter-bar">
          <label>
            Season
            <select name="season" defaultValue={selectedSeason.id}>
              {data.seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}
                </option>
              ))}
            </select>
          </label>

          {seasonDivisions.length > 0 && (
            <label>
              Division
              <select name="division" defaultValue={selectedDivision?.id}>
                {seasonDivisions.map((division) => (
                  <option key={division.id} value={division.id}>
                    {division.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <button type="submit" className="button primary">View Bracket</button>
        </form>
      </section>

      {selectedDivision ? (
        <PlayoffBracketView
          tournament={tournament}
          divisions={seasonDivisions.map((d) => ({ id: d.id, name: d.name }))}
          canManage={canManage}
        />
      ) : (
        <section className="panel empty">
          <h2>No divisions in this season.</h2>
          <p>Add divisions in League Dashboard to generate playoff brackets.</p>
        </section>
      )}

      {/* League Records & Championship History */}
      <section className="panel" style={{ marginTop: "24px" }}>
        <div className="section-heading" style={{ margin: "0 0 12px" }}>
          <h2 style={{ margin: 0 }}>League Records &amp; History</h2>
          <Link href="/leaders" className="text-link" style={{ fontSize: "12.5px" }}>
            All-Time Leaders →
          </Link>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
          <div style={{ padding: "14px", background: "#081017", borderRadius: "10px", border: "1px solid var(--line)" }}>
            <span style={{ fontSize: "11px", color: "var(--muted)" }}>Seasons Archived</span>
            <div style={{ fontSize: "20px", fontWeight: 800, color: "var(--lime)", marginTop: "4px" }}>
              {data.seasons.length}
            </div>
          </div>
          <div style={{ padding: "14px", background: "#081017", borderRadius: "10px", border: "1px solid var(--line)" }}>
            <span style={{ fontSize: "11px", color: "var(--muted)" }}>Championship Series</span>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--text)", marginTop: "6px" }}>
              {selectedSeason.name} · {selectedDivision?.name || "All Divisions"}
            </div>
          </div>
          <div style={{ padding: "14px", background: "#081017", borderRadius: "10px", border: "1px solid var(--line)" }}>
            <span style={{ fontSize: "11px", color: "var(--muted)" }}>Hall of Fame &amp; Awards</span>
            <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "6px" }}>
              Past champions, single-season records, and award winners update upon final series completion.
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

