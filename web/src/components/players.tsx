// Stat categories, columns and small pieces shared by the Players page, player pages and team pages.
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { PlayerRow, Totals } from "../api";
import { usePlayers } from "../api";
import { ColTip, StatusPill, TeamMark } from "./bits";

/** NFL passer rating from totals: four parts (completion %, yards, TDs and interceptions per attempt), each capped at 0-2.375. */
export function passerRating(t: Totals): number | null {
  const att = t.pass_att ?? 0;
  if (!att) return null;
  const cap = (x: number) => Math.max(0, Math.min(2.375, x));
  const a = cap(((t.pass_cmp ?? 0) / att - 0.3) * 5);
  const b = cap(((t.pass_yds ?? 0) / att - 3) * 0.25);
  const c = cap(((t.pass_td ?? 0) / att) * 20);
  const d = cap(2.375 - ((t.pass_int ?? 0) / att) * 25);
  return ((a + b + c + d) / 6) * 100;
}

const ratio = (a: number | undefined, b: number | undefined) => (b ? (a ?? 0) / b : null);
const fixed = (digits: number) => (x: number | null) => (x === null ? "–" : x.toFixed(digits));
const whole = (x: number | null) => (x === null ? "0" : String(x));
const pct1 = (x: number | null) => (x === null ? "–" : (x * 100).toFixed(1));

export type StatKey = keyof Totals;

export interface Col {
  key: string;
  label: string;
  tip: ReactNode;
  value: (t: Totals) => number | null;
  show: (t: Totals) => string;
  /** a rate: ranked only with enough volume, `perGame` of `stat` for each game his team has played */
  min?: { stat: StatKey; perGame: number; what: string };
  /** a season number (per game, games played): not shown in a game log */
  seasonOnly?: boolean;
  wide?: boolean;
}

/** A counting stat: summed over games. */
const count = (key: StatKey, label: string, tip: ReactNode, extra: Partial<Col> = {}): Col => ({
  key, label, tip, value: (t) => t[key] ?? 0, show: (t) => whole(t[key] ?? null), ...extra,
});
const GP: Col = { key: "gp", label: "GP", tip: "Games played: games he shows up in the box score.", value: (t) => t.gp ?? 0, show: (t) => whole(t.gp ?? null), seasonOnly: true };
const perGame = (key: StatKey, label: string, tip: ReactNode): Col => ({
  key: `${key}_pg`, label, tip, value: (t) => ratio(t[key], t.gp), show: (t) => fixed(1)(ratio(t[key], t.gp)), seasonOnly: true,
});

export interface Category {
  key: "passing" | "rushing" | "receiving" | "defense" | "kicking" | "punting";
  label: string;
  /** whether a line has anything in this category */
  has: (t: Totals) => boolean;
  /** how much of his game this is, to pick a player's main categories */
  weight: (t: Totals) => number;
  /** the default sort */
  sort: string;
  /** the player page's headline numbers */
  tiles: string[];
  cols: Col[];
}

export const CATEGORIES: Category[] = [
  {
    key: "passing", label: "Passing", sort: "pass_yds",
    has: (t) => (t.pass_att ?? 0) > 0,
    weight: (t) => (t.pass_att ?? 0) * 1.2,
    tiles: ["pass_yds", "pass_td", "cmp_pct", "rating"],
    cols: [
      GP,
      count("pass_cmp", "CMP", "Completions."),
      count("pass_att", "ATT", "Passes thrown."),
      { key: "cmp_pct", label: "CMP%", tip: "Completion percentage.", value: (t) => ratio(t.pass_cmp, t.pass_att), show: (t) => pct1(ratio(t.pass_cmp, t.pass_att)),
        min: { stat: "pass_att", perGame: 14, what: "14 passes" } },
      count("pass_yds", "YDS", "Passing yards."),
      { key: "pass_ypa", label: "Y/A", tip: "Yards per pass thrown.", value: (t) => ratio(t.pass_yds, t.pass_att), show: (t) => fixed(1)(ratio(t.pass_yds, t.pass_att)),
        min: { stat: "pass_att", perGame: 14, what: "14 passes" } },
      count("pass_td", "TD", "Touchdown passes."),
      count("pass_int", "INT", "Interceptions thrown."),
      count("sacked", "SCK", "Times sacked.", { wide: true }),
      { key: "rating", label: "RTG", tip: "Passer rating, the NFL's formula: 158.3 is perfect, about 90 is average now.",
        value: (t) => passerRating(t), show: (t) => fixed(1)(passerRating(t)), min: { stat: "pass_att", perGame: 14, what: "14 passes" } },
      perGame("pass_yds", "Y/G", "Passing yards per game played."),
    ],
  },
  {
    key: "rushing", label: "Rushing", sort: "rush_yds",
    has: (t) => (t.rush_att ?? 0) > 0,
    weight: (t) => t.rush_att ?? 0,
    tiles: ["rush_yds", "rush_td", "rush_ypc", "rush_yds_pg"],
    cols: [
      GP,
      count("rush_att", "ATT", "Carries."),
      count("rush_yds", "YDS", "Rushing yards."),
      { key: "rush_ypc", label: "Y/A", tip: "Yards per carry.", value: (t) => ratio(t.rush_yds, t.rush_att), show: (t) => fixed(1)(ratio(t.rush_yds, t.rush_att)),
        min: { stat: "rush_att", perGame: 6.25, what: "6.25 carries" } },
      count("rush_td", "TD", "Rushing touchdowns."),
      count("rush_long", "LNG", "Longest run.", { wide: true }),
      perGame("rush_yds", "Y/G", "Rushing yards per game played."),
      count("fumbles_lost", "FUML", "Fumbles lost (any kind of play).", { wide: true }),
    ],
  },
  {
    key: "receiving", label: "Receiving", sort: "rec_yds",
    has: (t) => (t.rec ?? 0) > 0 || (t.targets ?? 0) > 0,
    weight: (t) => (t.targets ?? t.rec ?? 0) * 1.1,
    tiles: ["rec", "rec_yds", "rec_td", "rec_ypr"],
    cols: [
      GP,
      count("rec", "REC", "Catches."),
      count("targets", "TGT", "Passes thrown his way."),
      count("rec_yds", "YDS", "Receiving yards."),
      { key: "rec_ypr", label: "Y/R", tip: "Yards per catch.", value: (t) => ratio(t.rec_yds, t.rec), show: (t) => fixed(1)(ratio(t.rec_yds, t.rec)),
        min: { stat: "rec", perGame: 1.875, what: "1.875 catches" } },
      count("rec_td", "TD", "Receiving touchdowns."),
      count("rec_long", "LNG", "Longest catch.", { wide: true }),
      perGame("rec_yds", "Y/G", "Receiving yards per game played."),
    ],
  },
  {
    key: "defense", label: "Defense", sort: "tackles",
    has: (t) => (t.tackles ?? 0) + (t.sacks ?? 0) + (t.ints ?? 0) + (t.pd ?? 0) > 0,
    weight: (t) => (t.tackles ?? 0) * 1.5 + (t.sacks ?? 0) * 6 + (t.ints ?? 0) * 8 + (t.pd ?? 0) * 3,
    tiles: ["tackles", "sacks", "ints", "pd"],
    cols: [
      GP,
      count("tackles", "TCKL", "Tackles, solo and assisted."),
      count("solo", "SOLO", "Solo tackles.", { wide: true }),
      count("sacks", "SACK", "Sacks (a shared sack counts half)."),
      count("tfl", "TFL", "Tackles for a loss."),
      count("qb_hits", "QBH", "Hits on the quarterback.", { wide: true }),
      count("pd", "PD", "Passes defended: broken up or intercepted."),
      count("ints", "INT", "Interceptions."),
      count("def_td", "TD", "Defensive touchdowns."),
    ],
  },
  {
    key: "kicking", label: "Kicking", sort: "kick_pts",
    has: (t) => (t.fga ?? 0) + (t.xpa ?? 0) > 0,
    weight: (t) => ((t.fga ?? 0) + (t.xpa ?? 0)) * 10,
    tiles: ["fgm", "fg_pct", "fg_long", "kick_pts"],
    cols: [
      GP,
      count("fgm", "FGM", "Field goals made."),
      count("fga", "FGA", "Field goals tried."),
      { key: "fg_pct", label: "FG%", tip: "Field goal percentage.", value: (t) => ratio(t.fgm, t.fga), show: (t) => pct1(ratio(t.fgm, t.fga)),
        min: { stat: "fga", perGame: 1, what: "one field goal try" } },
      count("fg_long", "LNG", "Longest field goal."),
      count("xpm", "XPM", "Extra points made."),
      count("xpa", "XPA", "Extra points tried.", { wide: true }),
      count("kick_pts", "PTS", "Points scored kicking."),
    ],
  },
  {
    key: "punting", label: "Punting", sort: "punt_yds",
    has: (t) => (t.punts ?? 0) > 0,
    weight: (t) => (t.punts ?? 0) * 10,
    tiles: ["punts", "punt_avg", "punt_yds"],
    cols: [
      GP,
      count("punts", "PUNTS", "Punts."),
      count("punt_yds", "YDS", "Punting yards."),
      { key: "punt_avg", label: "AVG", tip: "Yards per punt (gross).", value: (t) => ratio(t.punt_yds, t.punts), show: (t) => fixed(1)(ratio(t.punt_yds, t.punts)),
        min: { stat: "punts", perGame: 2.5, what: "2.5 punts" } },
    ],
  },
];

export const categoryOf = (key: string | null) => CATEGORIES.find((c) => c.key === key) ?? CATEGORIES[0];

/** The categories a player's line has, his biggest part first (a quarterback: passing, then rushing). */
export function mainCategories(t: Totals): Category[] {
  return CATEGORIES.filter((c) => c.has(t)).sort((a, b) => b.weight(t) - a.weight(t));
}

/** Add season lines up: counting stats summed, the longest kept. */
export function sumTotals(lines: Totals[]): Totals {
  const out: Totals = {};
  for (const line of lines) {
    for (const [k, v] of Object.entries(line) as [StatKey, unknown][]) {
      if (typeof v !== "number" || k === "rating" || k === "qbr") continue;
      out[k] = k.endsWith("_long") ? Math.max(out[k] ?? 0, v) : (out[k] ?? 0) + v;
    }
  }
  return out;
}

/** Whether a row counts in the ranking on `col`: enough volume for a rate, measured against his team's games. */
export function qualifies(col: Col, p: Totals, teamGames: number): boolean {
  if (!col.min) return true;
  return (p[col.min.stat] ?? 0) >= col.min.perGame * Math.max(1, teamGames);
}

// --- people ---------------------------------------------------------------------------------

/** A name for searching: no accents, case, dots, apostrophes or hyphens ("Ja'Marr" finds "jamarr"). */
export const foldName = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.'’\-]/g, "").replace(/\s+/g, " ").trim();

const POSITIONS: Record<string, string> = {
  QB: "Quarterback", RB: "Running back", FB: "Fullback", WR: "Wide receiver", TE: "Tight end", OT: "Offensive tackle", T: "Tackle",
  G: "Guard", OG: "Guard", C: "Center", OL: "Offensive lineman", DE: "Defensive end", DT: "Defensive tackle", NT: "Nose tackle",
  DL: "Defensive lineman", LB: "Linebacker", ILB: "Inside linebacker", OLB: "Outside linebacker", MLB: "Middle linebacker",
  CB: "Cornerback", S: "Safety", FS: "Free safety", SS: "Strong safety", DB: "Defensive back", K: "Kicker", PK: "Kicker", P: "Punter",
  LS: "Long snapper",
};
export const positionName = (pos: string | null | undefined) => (pos ? (POSITIONS[pos] ?? pos) : null);

const HEADSHOTS = "https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full";

export function Headshot({ id, name, size = 96, tryLoad = true }: { id: string; name: string; size?: number; tryLoad?: boolean }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (!tryLoad || failed) {
    const initials = name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("");
    return <span className="headshot headshot-blank" style={{ ...style, fontSize: size * 0.36 }} aria-hidden>{initials}</span>;
  }
  return (
    <span className="headshot" style={style}>
      <img src={`${HEADSHOTS}/${id}.png&w=350&h=254`} alt="" onError={() => setFailed(true)} />
    </span>
  );
}

let pageSet: { from: string[] | undefined; ids: Set<string> } = { from: undefined, ids: new Set() };

/** Ids that have a player page on this site (built once per players.json). */
export function usePageIds(): Set<string> | null {
  const players = usePlayers();
  const ids = players.data?.page_ids;
  if (!ids) return null;
  if (pageSet.from !== ids) pageSet = { from: ids, ids: new Set(ids) };
  return pageSet.ids;
}

/** A player's name: his page here when he has one, else ESPN's. */
export function PlayerName({ id, name }: { id?: string | null; name: string | null }) {
  const pages = usePageIds();
  if (!name) return null;
  if (!id) return <>{name}</>;
  if (pages?.has(id)) return <Link to={`/player/${id}`} className="player-link">{name}</Link>;
  return (
    <a href={`https://www.espn.com/nfl/player/_/id/${id}`} target="_blank" rel="noopener noreferrer" className="player-link" title={`${name} on ESPN`}>
      {name}
    </a>
  );
}

// --- the stat table ---------------------------------------------------------------------------

/** One category's table: the Players page (ranked, with team logos) and a team page (its own players). */
export function StatTable({ rows, cat, sort, asc, onSort, rank, teamGames, showTeam = true }: {
  rows: PlayerRow[];
  cat: Category;
  sort: string;
  asc: boolean;
  onSort: (key: string) => void;
  /** number the rows (only those that qualify on the sorted column) */
  rank?: boolean;
  teamGames: (p: PlayerRow) => number;
  showTeam?: boolean;
}) {
  const col = cat.cols.find((c) => c.key === sort);
  const arrow = (key: string) => (key === sort ? <span className="sort-arrow" aria-hidden>{asc ? "▲" : "▼"}</span> : null);
  const ariaSort = (key: string) => (key === sort ? (asc ? "ascending" : "descending") : undefined);
  return (
    <div className="scroll-x">
      <table className="table compact players-table">
        <thead>
          <tr>
            {rank && <th className="num sticky-1"><ColTip label="#" tip="Place in the current sort." /></th>}
            <th className={rank ? "sticky-2" : "sticky-0"} aria-sort={ariaSort("name")}>
              <ColTip label={<>Player{arrow("name")}</>} tip="Sort by name." onClick={() => onSort("name")} />
            </th>
            <th className="wide-only"><ColTip label="Pos" tip="Position (from his team's roster; blank when he's on none)." /></th>
            {cat.cols.map((c) => (
              <th key={c.key} className={`num${c.wide ? " wide-only" : ""}`} aria-sort={ariaSort(c.key)}>
                <ColTip label={<>{arrow(c.key)}{c.label}</>} tip={c.tip} onClick={() => onSort(c.key)} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => {
            const ok = !col || qualifies(col, p, teamGames(p));
            return (
              <tr key={p.id}>
                {rank && <td className="num muted sticky-1">{ok ? i + 1 : ""}</td>}
                <td className={rank ? "sticky-2" : "sticky-0"}>
                  <span className="player-cell">
                    {showTeam && (p.team ? <TeamMark abbr={p.team} label="none" size={20} /> : <span className="logo-gap" />)}
                    {(p.teams?.length ?? 0) > 1 && <span className="muted small traded" title={`Played for ${p.teams!.join(", ")}`}>{p.teams!.length} teams</span>}
                    <PlayerName id={p.id} name={p.name} />
                    {p.status && <span className="wide-only"><StatusPill status={p.status} /></span>}
                  </span>
                </td>
                <td className="wide-only muted" title={positionName(p.pos) ?? undefined}>{p.pos ?? ""}</td>
                {cat.cols.map((c) => (
                  <td key={c.key} className={`num${c.key === sort ? " sorted" : ""}${c.wide ? " wide-only" : ""}${c.min && !qualifies(c, p, teamGames(p)) ? " muted" : ""}`}>
                    {c.show(p)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Sort rows on a column: those that qualify first (on rates), then the rest; ties by the category's main stat. */
export function sortRows(rows: PlayerRow[], cat: Category, sort: string, asc: boolean, teamGames: (p: PlayerRow) => number): PlayerRow[] {
  const col = cat.cols.find((c) => c.key === sort);
  const main = cat.cols.find((c) => c.key === cat.sort)!;
  return [...rows].sort((a, b) => {
    if (sort === "name" || !col) return (a.name ?? "").localeCompare(b.name ?? "") * (asc ? 1 : -1);
    const qa = qualifies(col, a, teamGames(a)), qb = qualifies(col, b, teamGames(b));
    if (qa !== qb) return qa ? -1 : 1;
    const va = col.value(a), vb = col.value(b);
    if (va === null) return vb === null ? 0 : 1;
    if (vb === null) return -1;
    return (asc ? va - vb : vb - va) || (main.value(b) ?? 0) - (main.value(a) ?? 0);
  });
}
