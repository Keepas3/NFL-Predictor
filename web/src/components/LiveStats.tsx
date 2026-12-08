import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { pct } from "../format";
import type { BoxGroup, LiveBox } from "../live";
import { periodName, periodSeconds } from "../live";
import { ColTip, TeamLogo, TeamMark } from "./bits";

type Box = NonNullable<LiveBox>;

/** A player's ESPN page (no player pages on this site yet). */
export function PlayerName({ id, name }: { id?: string | null; name: string | null }) {
  if (!name) return null;
  if (!id) return <>{name}</>;
  return (
    <a href={`https://www.espn.com/nfl/player/_/id/${id}`} target="_blank" rel="noopener noreferrer" className="player-link" title={`${name} on ESPN`}>
      {name}
    </a>
  );
}

// --- top performers ----------------------------------------------------------------

/** Each team's leader in passing, rushing and receiving yards. */
export function TopPerformers({ box }: { box: Box }) {
  if (!box.leaders.home.length && !box.leaders.away.length) return null;
  return (
    <div className="section">
      <h2>Top performers</h2>
      <div className="two-col">
        {(["away", "home"] as const).map((side) => (
          <div key={side}>
            <h3><TeamMark abbr={box.teams[side].abbr} size={22} label="full" link /></h3>
            <div className="leader-tiles">
              {box.leaders[side].map((l) => (
                <div className="leader-tile" key={l.stat}>
                  <div className="leader-stat">{l.stat}</div>
                  <div className="leader-val">{l.value}<span className="leader-unit"> yds</span></div>
                  <div className="leader-name"><PlayerName id={l.id} name={l.name} /></div>
                  {l.line && <div className="leader-line">{l.line}</div>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- scoring summary -----------------------------------------------------------------

/** Every score in order, quarter by quarter, with the running score. */
export function ScoringSummary({ box }: { box: Box }) {
  if (!box.scoring.length) return null;
  const { home, away } = { home: box.teams.home.abbr, away: box.teams.away.abbr };
  const periods = [...new Set(box.scoring.map((s) => s.period))];
  return (
    <div className="section">
      <h2>Scoring summary</h2>
      <div className="scroll-x">
        <table className="table compact scoring-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Play</th>
              <th className="num"><TeamMark abbr={away} size={16} /></th>
              <th className="num"><TeamMark abbr={home} size={16} /></th>
            </tr>
          </thead>
          {periods.map((p) => (
            <tbody key={p}>
              <tr className="date-row"><th colSpan={4} scope="colgroup">{p <= 4 ? `${ordinal(p)} quarter` : periodName(p)}</th></tr>
              {box.scoring.filter((s) => s.period === p).map((s, i) => (
                <tr key={i}>
                  <td className="nowrap muted">{s.clock}</td>
                  <td>
                    <span className="scoring-play">
                      {s.team && <TeamLogo abbr={s.team} size={18} alt={s.team} />}
                      <span><b>{s.type}</b> <span className="muted">{s.text}</span></span>
                    </span>
                  </td>
                  <td className={`num ${s.team === away ? "strong" : "muted"}`}>{s.away}</td>
                  <td className={`num ${s.team === home ? "strong" : "muted"}`}>{s.home}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

// --- win chance through the game -----------------------------------------------------

/** ESPN's win chance for the home team after every play, with our pre-game forecast as a dashed line.
 * `forecast`: the home team's pre-game chance (not for games from before the site's forecasts). */
export function WinChanceChart({ box, forecast }: { box: Box; forecast?: number }) {
  if (box.winProb.length < 2) return null;
  const { home, away } = { home: box.teams.home.abbr, away: box.teams.away.abbr };
  // period starts, so the quarters can be marked
  const starts: number[] = [];
  let total = 0;
  for (let p = 1; p <= box.periods; p++) {
    starts.push(total);
    total += periodSeconds(p);
  }
  const mids = starts.map((s, i) => s + periodSeconds(i + 1) / 2);
  const last = box.winProb[box.winProb.length - 1].home;
  const leading = (p: number) => (p >= 0.5 ? `${home} ${pct(p)}` : `${away} ${pct(1 - p)}`);
  return (
    <div className="section">
      <div className="section-head">
        <h2>Win chance during the game</h2>
        {box.state === "in" && <span className="small"><span className="live-dot">Now</span> {leading(last)}</span>}
      </div>
      <div className="chart-legend small">
        <span><i className="swatch" style={{ background: "var(--series-1)" }} />{home} win chance (ESPN), after each play</span>
        {forecast !== undefined && (
          <span><i className="swatch dashed" />Our forecast before kickoff: {leading(forecast)}</span>
        )}
      </div>
      <div className="chart" style={{ height: 200 }}>
        <ResponsiveContainer>
          <LineChart data={box.winProb} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis
              type="number"
              dataKey="t"
              domain={[0, total]}
              ticks={mids}
              tickFormatter={(t: number) => periodName(mids.indexOf(t) + 1)}
              tickLine={false}
              stroke="var(--axis)"
              tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
            />
            <YAxis
              domain={[0, 1]}
              ticks={[0, 0.5, 1]}
              width={42}
              stroke="var(--axis)"
              tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
              tickFormatter={(v: number) => (v === 1 ? home : v === 0 ? away : "50%")}
            />
            {starts.slice(1).map((s) => <ReferenceLine key={s} x={s} stroke="var(--axis)" strokeOpacity={0.5} />)}
            <ReferenceLine y={0.5} stroke="var(--axis)" />
            {forecast !== undefined && <ReferenceLine y={forecast} stroke="var(--series-2)" strokeDasharray="4 3" />}
            <Tooltip
              contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8 }}
              labelFormatter={(_, items) => items?.[0]?.payload?.label ?? ""}
              formatter={(v) => [leading(Number(v)), "Win chance"]}
            />
            <Line type="stepAfter" dataKey="home" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="muted small">The higher the line, the better {home}'s chance; the lower, the better {away}'s.</p>
    </div>
  );
}

// --- team stats ----------------------------------------------------------------------

type Stats = Record<string, string>;
interface Row {
  label: string;
  /** the number the two sides are compared on */
  value: (s: Stats) => number;
  /** how it is printed, when not just the number */
  show?: (s: Stats) => string;
  /** what is printed under it ("9-16") */
  sub?: (s: Stats) => string | undefined;
  /** fewer is better (turnovers, penalties) */
  lower?: boolean;
}

const n = (s: Stats, key: string) => (s[key] === undefined || s[key] === "" ? NaN : Number(s[key]));
/** "9-16" or "28/43" -> [9, 16] */
const pair = (s: Stats, key: string): [number, number] => {
  const parts = (s[key] ?? "").split(/[-/]/).map(Number);
  return parts.length === 2 ? [parts[0], parts[1]] : [NaN, NaN];
};
const rate = (s: Stats, key: string) => {
  const [made, att] = pair(s, key);
  return att > 0 ? Math.round((100 * made) / att) : att === 0 ? 0 : NaN;
};
const clockSeconds = (s: Stats, key: string) => {
  const [m, sec] = (s[key] ?? "").split(":").map(Number);
  return Number.isFinite(m) && Number.isFinite(sec) ? m * 60 + sec : NaN;
};

const ROWS: Row[] = [
  { label: "Total yards", value: (s) => n(s, "totalYards") },
  { label: "Yards per play", value: (s) => n(s, "yardsPerPlay") },
  { label: "Passing yards", value: (s) => n(s, "netPassingYards"), sub: (s) => s.completionAttempts && `${s.completionAttempts.replace("/", " of ")} completed` },
  { label: "Rushing yards", value: (s) => n(s, "rushingYards"), sub: (s) => s.rushingAttempts && `${s.rushingAttempts} carries` },
  { label: "First downs", value: (s) => n(s, "firstDowns") },
  { label: "3rd down conversions", value: (s) => rate(s, "thirdDownEff"), show: (s) => `${rate(s, "thirdDownEff")}%`, sub: (s) => s.thirdDownEff },
  { label: "4th down conversions", value: (s) => rate(s, "fourthDownEff"), show: (s) => (pair(s, "fourthDownEff")[1] ? `${rate(s, "fourthDownEff")}%` : "–"), sub: (s) => s.fourthDownEff },
  { label: "Red zone touchdowns", value: (s) => rate(s, "redZoneAttempts"), show: (s) => (pair(s, "redZoneAttempts")[1] ? `${rate(s, "redZoneAttempts")}%` : "–"), sub: (s) => s.redZoneAttempts },
  { label: "Turnovers", value: (s) => n(s, "turnovers"), lower: true, sub: (s) => (s.interceptions !== undefined ? `${s.interceptions} INT, ${s.fumblesLost ?? 0} fumbles lost` : undefined) },
  { label: "Sacks taken", value: (s) => pair(s, "sacksYardsLost")[0], lower: true, sub: (s) => s.sacksYardsLost && `${pair(s, "sacksYardsLost")[1]} yards lost` },
  { label: "Penalties", value: (s) => pair(s, "totalPenaltiesYards")[0], lower: true, sub: (s) => s.totalPenaltiesYards && `${pair(s, "totalPenaltiesYards")[1]} yards` },
  { label: "Time of possession", value: (s) => clockSeconds(s, "possessionTime"), show: (s) => s.possessionTime ?? "" },
];

/** Both teams' numbers side by side, the better one of each pair in bold. */
export function TeamStats({ box }: { box: Box }) {
  const a = box.teams.away.stats, h = box.teams.home.stats;
  const rows = ROWS.filter((r) => Number.isFinite(r.value(a)) && Number.isFinite(r.value(h)));
  if (rows.length === 0) return null;
  return (
    <div className="section">
      <h2>Team stats</h2>
      <div className="stat-head">
        <TeamMark abbr={box.teams.away.abbr} size={24} label="short" link />
        <TeamMark abbr={box.teams.home.abbr} size={24} label="short" link />
      </div>
      {rows.map((r) => {
        const va = r.value(a), vh = r.value(h);
        const max = Math.max(va, vh, 1);
        const better = va === vh ? null : (va > vh) !== !!r.lower ? "away" : "home";
        const cell = (side: "away" | "home", v: number, s: Stats) => (
          <div className={`stat-val stat-${side} ${better && better !== side ? "worse" : ""}`}>
            <b>{r.show ? r.show(s) : v}</b>
            {r.sub?.(s) && <span className="muted small">{r.sub(s)}</span>}
          </div>
        );
        return (
          <div className="stat-row" key={r.label}>
            {cell("away", va, a)}
            <div className="stat-mid">
              <div className="small muted">{r.label}</div>
              <div className="stat-bars" aria-hidden>
                <span className="stat-half away"><span className={`stat-bar ${better === "home" ? "worse" : ""}`} style={{ width: `${(va / max) * 100}%` }} /></span>
                <span className="stat-half home"><span className={`stat-bar ${better === "away" ? "worse" : ""}`} style={{ width: `${(vh / max) * 100}%` }} /></span>
              </div>
            </div>
            {cell("home", vh, h)}
          </div>
        );
      })}
    </div>
  );
}

// --- box score -----------------------------------------------------------------------

const GROUPS: { name: string; title: string; sortBy: string }[] = [
  { name: "passing", title: "Passing", sortBy: "YDS" },
  { name: "rushing", title: "Rushing", sortBy: "YDS" },
  { name: "receiving", title: "Receiving", sortBy: "YDS" },
  { name: "defensive", title: "Defense", sortBy: "TOT" },
  { name: "interceptions", title: "Interceptions", sortBy: "INT" },
  { name: "fumbles", title: "Fumbles", sortBy: "FUM" },
  { name: "kicking", title: "Kicking", sortBy: "PTS" },
  { name: "punting", title: "Punting", sortBy: "NO" },
  { name: "kickReturns", title: "Kick returns", sortBy: "YDS" },
  { name: "puntReturns", title: "Punt returns", sortBy: "YDS" },
];

/** What ESPN's column labels mean, by group where the same label means different things. */
const LABEL_TIPS: Record<string, string> = {
  "C/ATT": "Completions / pass attempts.",
  YDS: "Yards.",
  AVG: "Average yards per attempt, carry, catch or return.",
  TD: "Touchdowns.",
  INT: "Interceptions.",
  SACKS: "Times sacked, and the yards lost.",
  QBR: "ESPN's Total QBR, 0 to 100: how much the quarterback added on every play (passing, running, sacks, penalties).",
  RTG: "Passer rating (NFL formula, 0 to 158.3), from completions, yards, touchdowns and interceptions per attempt.",
  CAR: "Carries (rushing attempts).",
  LONG: "Longest play.",
  REC: "Receptions (catches).",
  TGTS: "Targets: passes thrown his way.",
  FUM: "Fumbles.",
  LOST: "Fumbles lost to the other team.",
  REC_fumbles: "Fumbles recovered.",
  TOT: "Total tackles.",
  SOLO: "Solo tackles.",
  TFL: "Tackles for loss: tackles behind the line of scrimmage.",
  PD: "Passes defended: passes knocked away or intercepted.",
  "QB HTS": "Hits on the quarterback.",
  FG: "Field goals made / attempted.",
  PCT: "Field goal percentage.",
  XP: "Extra points made / attempted.",
  PTS: "Points scored by kicking.",
  NO: "Number of punts or returns.",
  TB: "Touchbacks.",
  "In 20": "Punts downed inside the opponent's 20-yard line.",
};

/** The first number in a stat ("28/43" -> 28, "2-14" -> 2, "--" -> NaN), for sorting. */
export function statValue(v: string | undefined): number {
  const m = /-?\d+(\.\d+)?/.exec(v ?? "");
  return m ? Number(m[0]) : NaN;
}

/** The quarter-by-quarter score, then every box-score group with both teams side by side. */
export function BoxScore({ box }: { box: Box }) {
  const names = GROUPS.filter((g) => box.teams.away.groups.some((x) => x.name === g.name) || box.teams.home.groups.some((x) => x.name === g.name));
  return (
    <div className="section">
      <h2>Box score {box.state === "in" && <span className="live-dot small">live</span>}</h2>
      <LineScore box={box} />
      {names.map((g) => (
        <div className="box-group" key={g.name}>
          <h3>{g.title}</h3>
          <div className="two-col">
            {(["away", "home"] as const).map((s) => {
              const group = box.teams[s].groups.find((x) => x.name === g.name);
              return group ? <GroupTable key={s} abbr={box.teams[s].abbr} group={group} sortBy={g.sortBy} /> : <div key={s} />;
            })}
          </div>
        </div>
      ))}
      <p className="muted small">Tap a column to sort by it. Player names open their ESPN pages.</p>
    </div>
  );
}

export function LineScore({ box }: { box: Box }) {
  const quarters = Math.max(box.linescores.home.length, box.linescores.away.length);
  if (!quarters) return null;
  return (
    <div className="scroll-x">
      <table className="table compact linescore">
        <thead>
          <tr>
            <th />
            {Array.from({ length: quarters }, (_, i) => <th className="num" key={i}>{periodName(i + 1)}</th>)}
            <th className="num">T</th>
          </tr>
        </thead>
        <tbody>
          {(["away", "home"] as const).map((s) => (
            <tr key={s}>
              <td><TeamMark abbr={box.teams[s].abbr} link /></td>
              {Array.from({ length: quarters }, (_, i) => <td className="num" key={i}>{box.linescores[s][i] ?? ""}</td>)}
              <td className="num"><b>{box.linescores[s].reduce((a, b) => a + b, 0)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupTable({ abbr, group, sortBy }: { abbr: string; group: BoxGroup; sortBy: string }) {
  const [sort, setSort] = useState<string | null>(group.labels.includes(sortBy) ? sortBy : null);
  const [asc, setAsc] = useState(false);
  const rows = [...group.players];
  if (sort) {
    rows.sort((a, b) => {
      const va = statValue(a.stats[sort]), vb = statValue(b.stats[sort]);
      if (Number.isNaN(va)) return Number.isNaN(vb) ? 0 : 1;
      if (Number.isNaN(vb)) return -1;
      return asc ? va - vb : vb - va;
    });
  }
  const click = (label: string) => {
    if (label === sort) setAsc(!asc);
    else {
      setSort(label);
      setAsc(false);
    }
  };
  return (
    <div className="scroll-x">
      <table className="table compact box-table">
        <thead>
          <tr>
            <th><TeamMark abbr={abbr} size={18} link /></th>
            {group.labels.map((l) => (
              <th className="num" key={l} aria-sort={l === sort ? (asc ? "ascending" : "descending") : undefined}>
                <ColTip
                  label={<>{l === sort && <span className="sort-arrow" aria-hidden>{asc ? "▲" : "▼"}</span>}{l}</>}
                  tip={LABEL_TIPS[`${l}_${group.name}`] ?? LABEL_TIPS[l] ?? l}
                  onClick={() => click(l)}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.id ?? `${p.name}-${i}`}>
              <td className="nowrap"><PlayerName id={p.id} name={p.name} /></td>
              {group.labels.map((l) => <td className={`num ${l === sort ? "sorted" : ""}`} key={l}>{p.stats[l]}</td>)}
            </tr>
          ))}
          {group.totals && group.players.length > 1 && (
            <tr className="totals-row">
              <td className="muted">Team</td>
              {group.labels.map((l, i) => <td className="num muted" key={l}>{group.totals?.[i] ?? ""}</td>)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
