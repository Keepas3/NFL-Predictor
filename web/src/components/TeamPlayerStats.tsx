import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { PlayerRow } from "../api";
import { usePlayers } from "../api";
import { CATEGORIES, sortRows, StatTable, type Category } from "./players";

/** A team's players this season, one stat category at a time (everyone who played for the team, traded players too). */
export function TeamPlayerStats({ abbr }: { abbr: string }) {
  const players = usePlayers();
  const [cat, setCat] = useState<Category>(CATEGORIES[0]);
  const [sort, setSort] = useState<string>(CATEGORIES[0].sort);
  const [asc, setAsc] = useState(false);
  const games = players.data?.team_games[abbr] ?? 0;
  const teamGames = useMemo(() => (p: PlayerRow) => games || p.gp, [games]);
  const mine = useMemo(
    () => (players.data?.players ?? []).filter((p) => p.team === abbr || !!p.teams?.includes(abbr)),
    [players.data, abbr],
  );
  const rows = useMemo(() => sortRows(mine.filter((p) => cat.has(p)), cat, sort, asc, teamGames), [mine, cat, sort, asc, teamGames]);
  if (!players.data || !mine.some((p) => p.gp > 0)) return null;
  const pick = (c: Category) => {
    setCat(c);
    setSort(c.sort);
    setAsc(false);
  };
  const sortBy = (key: string) => {
    if (key === sort) setAsc(!asc);
    else {
      setSort(key);
      setAsc(key === "name");
    }
  };
  return (
    <div className="section">
      <div className="section-head">
        <h2>Player stats, {players.data.season_label}</h2>
        <Link className="small" to={`/players?team=${abbr}${cat.key === "passing" ? "" : `&cat=${cat.key}`}`}>Against the league →</Link>
      </div>
      <div className="seg cat-seg" role="group" aria-label="Stat category">
        {CATEGORIES.filter((c) => mine.some((p) => c.has(p))).map((c) => (
          <button key={c.key} type="button" aria-pressed={c.key === cat.key} onClick={() => pick(c)}>{c.label}</button>
        ))}
      </div>
      <StatTable rows={rows} cat={cat} sort={sort} asc={asc} onSort={sortBy} teamGames={teamGames} showTeam={false} />
      <p className="muted small footnote">Regular season. A player who joined from another team shows his totals for both.</p>
    </div>
  );
}
