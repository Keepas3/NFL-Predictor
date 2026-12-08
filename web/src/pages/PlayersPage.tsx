import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import type { PlayerRow } from "../api";
import { usePastPlayers, usePlayers } from "../api";
import { asConference, ConferenceSwitch, Failed, Loading, useTeams } from "../components/bits";
import { CATEGORIES, categoryOf, foldName, sortRows, StatTable } from "../components/players";
import { SeasonSelect, useSeasonParam } from "../components/seasons";

const PAGE = 50;

export function PlayersPage() {
  const { past, current, seasons, setSeason } = useSeasonParam();
  const [params, setParams] = useSearchParams();
  const now = usePlayers();
  const old = usePastPlayers(past ? past.season : null);
  const file = past ? old : now;
  const teams = useTeams();
  const cat = categoryOf(params.get("cat"));
  const hasPost = (file.data?.post.length ?? 0) > 0;
  const post = params.get("phase") === "post" && hasPost;
  const q = params.get("q") ?? "";
  const team = params.get("team") ?? "";
  const conf = asConference(params.get("conf"));
  const sort = params.get("sort") ?? cat.sort;
  const asc = params.get("dir") === "asc";
  const all = params.get("all") === "1";

  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const sortBy = (key: string) => {
    if (key === sort) set({ dir: asc ? null : "asc" });
    else set({ sort: key === cat.sort ? null : key, dir: key === "name" ? "asc" : null });
  };

  // rate minimums: in the regular season, per game his team has played; in the postseason, per game he played
  const teamGames = useMemo(() => {
    const tg = file.data?.team_games ?? {};
    return (p: PlayerRow) => (post ? p.gp : (p.team && tg[p.team]) || p.gp);
  }, [file.data, post]);

  const rows = useMemo(() => {
    const needle = foldName(q);
    const everyone = (post ? file.data?.post : file.data?.players) ?? [];
    // a player who changed teams counts for each of them (and so for each conference)
    const teamsOf = (p: PlayerRow) => [p.team, ...(p.teams ?? [])].filter((a): a is string => !!a);
    const list = everyone.filter(
      (p) =>
        cat.has(p) &&
        (!team || teamsOf(p).includes(team)) &&
        (!conf || teamsOf(p).some((a) => teams[a]?.conference === conf)) &&
        (!needle || foldName(p.name ?? "").includes(needle)),
    );
    return sortRows(list, cat, sort, asc, teamGames);
  }, [file.data, post, q, team, conf, teams, cat, sort, asc, teamGames]);

  if (file.isLoading || (!file.data && !file.error)) return <Loading what="Loading players" />;
  if (file.error || !file.data) return <Failed error={file.error} />;
  const shown = all || q || team ? rows : rows.slice(0, PAGE);
  const teamList = Object.values(teams).filter((t) => !conf || t.conference === conf).sort((a, b) => a.name.localeCompare(b.name));
  const col = cat.cols.find((c) => c.key === sort);

  return (
    <section>
      <h1>Players</h1>
      <p className="muted">
        {file.data.season_label} {post ? "postseason" : "regular season"}, season totals. Tap a column to sort by it; tap a player for his game log and
        past seasons.
      </p>
      <div className="seg cat-seg" role="group" aria-label="Stat category">
        {CATEGORIES.map((c) => (
          <button key={c.key} type="button" aria-pressed={c.key === cat.key}
            onClick={() => set({ cat: c.key === "passing" ? null : c.key, sort: null, dir: null, all: null })}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="filters">
        <SeasonSelect value={past?.season ?? null} seasons={seasons} current={current} onChange={(s) => setSeason(s)} label="Season" />
        {hasPost && (
          <select aria-label="Regular season or postseason" value={post ? "post" : "regular"} onChange={(e) => set({ phase: e.target.value === "post" ? "post" : null })}>
            <option value="regular">Regular season</option>
            <option value="post">Postseason</option>
          </select>
        )}
        <input type="search" placeholder="Search players" aria-label="Search players" value={q} onChange={(e) => set({ q: e.target.value })} />
        <ConferenceSwitch
          value={conf}
          // a team from the other conference no longer fits: drop it
          onChange={(c) => set({ conf: c || null, team: team && c && teams[team]?.conference !== c ? null : team || null })}
        />
        <select aria-label="Team" value={team} onChange={(e) => set({ team: e.target.value })}>
          <option value="">{conf ? `All ${conf} teams` : "All teams"}</option>
          {teamList.map((t) => <option key={t.abbr} value={t.abbr}>{t.name}</option>)}
        </select>
      </div>
      {col?.min && (
        <p className="muted small qualify-note">
          Ranked on {col.label}: players with at least {col.min.what} a game {post ? "he played" : "his team has played"}. Everyone else follows, unranked
          (in grey).
        </p>
      )}
      <div className="section">
        <StatTable rows={shown} cat={cat} sort={sort} asc={asc} onSort={sortBy} rank teamGames={teamGames} />
        {rows.length === 0 && <p className="muted pad-sm">No players match.</p>}
      </div>
      {shown.length < rows.length && (
        <button type="button" className="btn" onClick={() => set({ all: "1" })}>
          Show all {rows.length} players
        </button>
      )}
      <p className="muted small footnote">
        From ESPN's box scores, which go back to 2015 here. A player who changed teams shows his {past ? "last" : "current"} team and counts for every team
        he played for when you filter. Passer rating is the NFL's formula, worked out from the totals. See also <Link to="/ratings">team ratings</Link>.
      </p>
    </section>
  );
}
