import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { LogLine, PlayerFile, SeasonLine, Totals } from "../api";
import { NotFound, usePlayer } from "../api";
import { ColTip, Failed, Loading, StatusPill, TeamLogo, TeamMark } from "../components/bits";
import type { Category } from "../components/players";
import { CATEGORIES, Headshot, mainCategories, positionName, sumTotals } from "../components/players";
import { pastGameLink } from "../components/seasons";
import { sameWord, shortDate } from "../format";

const LOG_PAGE = 10;

const TILE_NAMES: Record<string, string> = {
  pass_yds: "Passing yards", pass_td: "Touchdown passes", cmp_pct: "Completion %", rating: "Passer rating",
  rush_yds: "Rushing yards", rush_td: "Rushing TDs", rush_ypc: "Yards a carry", rush_yds_pg: "Rushing yards a game",
  rec: "Catches", rec_yds: "Receiving yards", rec_td: "Receiving TDs", rec_ypr: "Yards a catch",
  tackles: "Tackles", sacks: "Sacks", ints: "Interceptions", pd: "Passes defended",
  fgm: "Field goals", fg_pct: "Field goal %", fg_long: "Longest field goal", kick_pts: "Points",
  punts: "Punts", punt_avg: "Yards a punt", punt_yds: "Punting yards",
};

export function PlayerPage() {
  const { id = "" } = useParams();
  const player = usePlayer(id);
  if (player.isLoading) return <Loading what="Loading player" />;
  if (player.error instanceof NotFound) return <div className="empty">No page for this player. <Link to="/players">All players</Link></div>;
  if (player.error || !player.data) return <Failed error={player.error} />;
  const p = player.data;
  const now = p.seasons.find((s) => s.season === p.season);
  const main = now ? mainCategories(now) : [];

  return (
    <section>
      <Link to="/players" className="small back-link">← All players</Link>
      <Hero p={p} />
      {p.injury && <InjuryNote injury={p.injury} />}
      {now && main.length > 0 ? (
        <Tiles cat={main[0]} t={now} label={p.season_label} />
      ) : p.on_roster ? (
        <p className="empty">No stats in {p.season_label} yet.</p>
      ) : null}
      <Games p={p} />
      {(p.seasons.length > 0 || p.post.length > 0) && <Seasons p={p} />}
    </section>
  );
}

function Hero({ p }: { p: PlayerFile }) {
  const bio = [
    p.age ? `Age ${p.age}` : null,
    p.height,
    p.weight,
    p.college,
    p.experience === 0 ? "Rookie" : p.experience ? `${p.experience} season${p.experience === 1 ? "" : "s"} in the NFL` : null,
  ].filter(Boolean);
  const last = p.seasons[p.seasons.length - 1];
  return (
    <header className="player-hero">
      {/* ESPN says whether a roster player has a headshot; for anyone else, try */}
      <Headshot id={p.id} name={p.name} tryLoad={p.headshot || !p.on_roster} />
      <div>
        <h1>{p.name}</h1>
        <div className="player-meta">
          {p.team && <TeamMark abbr={p.team} label="full" size={22} link />}
          {p.jersey && <span>#{p.jersey}</span>}
          {p.pos && <span>{positionName(p.pos)}</span>}
        </div>
        {bio.length > 0 && <div className="muted small">{bio.join(" · ")}</div>}
        {!p.on_roster && (
          <div className="muted small">Not on a current roster{last ? `; last played in ${last.label}${p.team ? ", for the team shown" : ""}` : ""}.</div>
        )}
        <a className="muted small" href={`https://www.espn.com/nfl/player/_/id/${p.id}`} target="_blank" rel="noopener noreferrer">
          ESPN profile ↗
        </a>
      </div>
    </header>
  );
}

function InjuryNote({ injury }: { injury: NonNullable<PlayerFile["injury"]> }) {
  const what = [sameWord(injury.injury, injury.status) ? null : injury.injury, injury.return_date ? `est. return ${shortDate(injury.return_date)}` : null];
  return (
    <div className="card injury-note">
      <StatusPill status={injury.status} /> {what.filter(Boolean).join(", ")}
      {injury.comment && <p className="muted small">{injury.comment}</p>}
    </div>
  );
}

/** This season's headline numbers in his main category. */
function Tiles({ cat, t, label }: { cat: Category; t: SeasonLine; label: string }) {
  const cols = cat.tiles.map((k) => cat.cols.find((c) => c.key === k)).filter((c) => !!c);
  return (
    <>
      <h2 className="page-section">{label} {cat.label.toLowerCase()} <span className="muted small">{t.gp} game{t.gp === 1 ? "" : "s"}</span></h2>
      <div className="stat-tiles">
        {cols.map((c) => (
          <div className="tile" key={c.key}>
            <div className="tile-label">{TILE_NAMES[c.key] ?? c.label}</div>
            <div className="tile-value">{c.show(t)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

/** The game log of one season: this one by default, or an earlier one (?log=2024). */
function Games({ p }: { p: PlayerFile }) {
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get("log")) || null;
  const pastSeasons = p.past_logs.map((l) => l.season);
  // null = this season; someone without a game this season starts on his last one
  const choice = asked && pastSeasons.includes(asked) ? asked : p.log.length ? null : (pastSeasons[0] ?? null);
  if (!p.log.length && !pastSeasons.length) return null;
  const log = choice === null ? p.log : (p.past_logs.find((l) => l.season === choice)?.games ?? []);
  const label = choice === null ? p.season_label : (p.past_logs.find((l) => l.season === choice)?.label ?? String(choice));
  const pick = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === "now") next.delete("log");
    else next.set("log", value);
    setParams(next, { replace: true });
  };
  return (
    <>
      <div className="section-head games-head">
        <h2 className="page-section">Game log, {label}</h2>
        {pastSeasons.length + (p.log.length ? 1 : 0) > 1 && (
          <select className="season-select" aria-label="Game log season" value={choice ?? "now"} onChange={(e) => pick(e.target.value)}>
            {p.log.length > 0 && <option value="now">{p.season_label} (now)</option>}
            {p.past_logs.map((l) => <option key={l.season} value={l.season}>{l.label}</option>)}
          </select>
        )}
      </div>
      <GameLog key={choice ?? "now"} log={log} season={choice} />
    </>
  );
}

const scoreText = (score: string) => score.replace("-", "–");

/** His games, with the columns of his main categories that season (a quarterback: passing, then rushing). */
function GameLog({ log, season }: { log: LogLine[]; season: number | null }) {
  const [all, setAll] = useState(false);
  const shown = all ? log : log.slice(0, LOG_PAGE);
  const cats = mainCategories(sumTotals(log)).slice(0, 2);
  const groups = cats.map((c) => ({ cat: c, cols: c.cols.filter((col) => !col.seasonOnly && !col.wide) }));
  return (
    <div className="section">
      <div className="scroll-x">
        <table className="table compact log-table">
          <thead>
            {groups.length > 1 && (
              <tr className="group-row">
                <th className="sticky-0" />
                <th colSpan={2} />
                {groups.map((g) => <th key={g.cat.key} colSpan={g.cols.length} className="group-head">{g.cat.label}</th>)}
              </tr>
            )}
            <tr>
              <th className="sticky-0">Date</th>
              <th>Opp</th>
              <th>Result</th>
              {groups.map((g) => g.cols.map((c, i) => (
                <th key={`${g.cat.key}-${c.key}`} className={`num${i === 0 && groups.length > 1 ? " group-start" : ""}`}>
                  <ColTip label={c.label} tip={c.tip} />
                </th>
              )))}
            </tr>
          </thead>
          <tbody>
            {shown.map((g) => (
              <tr key={g.id}>
                <td className="sticky-0 nowrap" title={g.week ?? undefined}>{shortDate(g.date)}</td>
                <td className="nowrap">
                  <span className="muted at-vs">{g.home ? "vs" : "@"}</span> <TeamMark abbr={g.opp} size={18} link />
                </td>
                <td className="nowrap">
                  {g.result && g.score ? (
                    <>
                      <span className={`form-box form-${g.result}`}>{g.result}</span>{" "}
                      <Link to={season ? pastGameLink(g.id, season) : `/game/${g.id}`}>{scoreText(g.score)}</Link>
                    </>
                  ) : "–"}
                  {g.type === 3 && g.week && <span className="note">{g.week}</span>}
                </td>
                {groups.map((gr) => gr.cols.map((c, i) => (
                  <td key={`${gr.cat.key}-${c.key}`} className={`num${i === 0 && groups.length > 1 ? " group-start" : ""}`}>
                    {gr.cat.has(g) || c.value(g) ? c.show(g) : "–"}
                  </td>
                )))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {log.length > LOG_PAGE && (
        <button type="button" className="btn" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${log.length} games`}
        </button>
      )}
      {cats.length === 0 && <p className="muted pad-sm">No stats in these games.</p>}
    </div>
  );
}

/** Season-by-season totals: one table per category he has numbers in, regular season or postseason. */
function Seasons({ p }: { p: PlayerFile }) {
  const hasPost = p.post.length > 0;
  const [phase, setPhase] = useState<"regular" | "post">(p.seasons.length ? "regular" : "post");
  const post = phase === "post" && hasPost;
  const lines = post ? p.post : p.seasons;
  const career = sumTotals(lines);
  career.gp = lines.reduce((n, l) => n + l.gp, 0);
  const cats = mainCategories(career);
  // rare categories (a receiver's two passes) after the main ones, and only when there is something to show
  const order = [...cats, ...CATEGORIES.filter((c) => !cats.includes(c) && lines.some((l) => c.has(l)))];
  return (
    <div className="section">
      <div className="section-head">
        <h2>Season by season</h2>
        {hasPost && (
          <div className="seg" role="group" aria-label="Regular season or postseason">
            <button type="button" aria-pressed={!post} onClick={() => setPhase("regular")} disabled={!p.seasons.length}>Regular season</button>
            <button type="button" aria-pressed={post} onClick={() => setPhase("post")}>Postseason</button>
          </div>
        )}
      </div>
      {order.map((cat) => (
        <SeasonTable key={cat.key} cat={cat} lines={lines.filter((l) => cat.has(l))} post={post} current={p.season} />
      ))}
      <p className="muted small footnote">
        {post ? "Postseason games only." : `Regular season only${hasPost ? "; switch to Postseason above for his playoff games" : ""}.`} Box scores on this
        site go back to 2015, so a longer career starts there. Total: every season shown.
      </p>
    </div>
  );
}

function SeasonTable({ cat, lines, post, current }: { cat: Category; lines: SeasonLine[]; post: boolean; current: number }) {
  if (!lines.length) return null;
  const total: Totals = { ...sumTotals(lines), gp: lines.reduce((n, l) => n + l.gp, 0) };
  return (
    <>
      <h3>{cat.label}</h3>
      <div className="scroll-x">
        <table className="table compact seasons-table">
          <thead>
            <tr>
              <th className="sticky-0">Season</th>
              <th>Team</th>
              {cat.cols.map((c) => (
                <th key={c.key} className={`num${c.wide ? " wide-only" : ""}`}><ColTip label={c.label} tip={c.tip} /></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.season}>
                <td className="sticky-0 nowrap">
                  <Link to={`/players?cat=${cat.key}${l.season !== current ? `&season=${l.season}` : ""}${post ? "&phase=post" : ""}`}
                    title={`Every player's ${l.label} ${cat.label.toLowerCase()}`}>
                    {l.label}
                  </Link>
                </td>
                <td className="nowrap">
                  {l.teams.length === 1 ? (
                    <TeamMark abbr={l.teams[0]} size={18} link />
                  ) : (
                    <span className="team-stack" title={l.teams.join(", ")}>
                      {l.teams.map((t) => <TeamLogo key={t} abbr={t} size={18} alt={t} />)}
                    </span>
                  )}
                </td>
                {cat.cols.map((c) => <td key={c.key} className={`num${c.wide ? " wide-only" : ""}`}>{c.show(l)}</td>)}
              </tr>
            ))}
            {lines.length > 1 && (
              <tr className="total-row">
                <td className="sticky-0">Total</td>
                <td />
                {cat.cols.map((c) => <td key={c.key} className={`num${c.wide ? " wide-only" : ""}`}>{c.show(total)}</td>)}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
