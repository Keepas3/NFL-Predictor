import { Link } from "react-router";
import type { Forecast, Injury, Lock, OutLine, PlayerLine, QbLine, Step } from "../api";
import { sameWord, signed } from "../format";
import { StatusPill, TeamMark } from "./bits";
import { PlayerName } from "./LiveStats";

/** "Why": each layer's contribution to the predicted margin, on one diverging scale.
 * Bars right of center favour the home team, left favour the away team. */
export function Breakdown({ steps, home, away, margin }: { steps: Step[]; home: string; away: string; margin: number }) {
  const rows = [...steps, { label: "Predicted margin", margin }];
  const scale = Math.max(4, ...rows.map((r) => Math.abs(r.margin)));
  return (
    <div className="breakdown" role="table" aria-label="How the predicted margin is built">
      <div className="breakdown-axis muted small">
        <span>← <span className="wide-only">favours </span><TeamMark abbr={away} size={16} link /></span>
        <span><span className="wide-only">favours </span><TeamMark abbr={home} size={16} link /> →</span>
      </div>
      {rows.map((r, i) => {
        const total = i === rows.length - 1;
        const w = (Math.abs(r.margin) / scale) * 50;
        const fav = r.margin > 0.05 ? home : r.margin < -0.05 ? away : null;
        return (
          <div className={`breakdown-row ${total ? "total" : ""}`} role="row" key={r.label}>
            <span className="breakdown-label" role="cell">{r.label}</span>
            <span className="breakdown-bar" role="cell" aria-hidden>
              <span className="breakdown-mid" />
              <span
                className={`breakdown-fill ${r.margin >= 0 ? "pos" : "neg"}`}
                style={r.margin >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }}
              />
            </span>
            <span className="breakdown-value" role="cell">
              {Math.abs(r.margin) < 0.05 ? "0.0" : `${fav} +${Math.abs(r.margin).toFixed(1)}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function playersOf(f: Forecast | Lock, side: "home" | "away"): PlayerLine[] {
  return ("teams" in f ? f.teams?.[side]?.players : (f as Lock).players?.[side]) ?? [];
}

/** Each team's expected starting quarterback, from a forecast or a lock; null before the quarterback layer. */
export function startersOf(f: Forecast | Lock): { home: QbLine | null; away: QbLine | null } | null {
  const pick = (side: "home" | "away") => (playersOf(f, side).find((p) => p.role === "starter") as QbLine | undefined) ?? null;
  const home = pick("home"), away = pick("away");
  return home || away ? { home, away } : null;
}

/** Each team's regular starters ruled out (the injury layer); null when nobody is. */
export function missingOf(f: Forecast | Lock): { home: OutLine[]; away: OutLine[] } | null {
  const pick = (side: "home" | "away") => playersOf(f, side).filter((p): p is OutLine => p.role === "out");
  const home = pick("home"), away = pick("away");
  return home.length || away.length ? { home, away } : null;
}

const GROUP_LABELS: Record<string, string> = {
  OL: "offensive line", REC: "receiver", RB: "running back", DL: "defensive line", LB: "linebacker", DB: "secondary",
};

/** "Starters out": the regulars the injury report rules out, and what each costs his team. */
export function MissingStarters({ out, home, away }: { out: { home: OutLine[]; away: OutLine[] } | null; home: string; away: string }) {
  if (!out) return null;
  return (
    <div className="starters">
      <h3>Other starters out</h3>
      <ul>
        {([["away", away], ["home", home]] as const).map(([side, abbr]) => {
          // regulars (about one start in three or more) by name; spot starters summed in one line
          const named = out[side].filter((p) => p.rate >= 0.3);
          const rest = out[side].filter((p) => p.rate < 0.3);
          const restPts = rest.reduce((a, p) => a + p.value, 0);
          return (
          <li key={side}>
            <TeamMark abbr={abbr} size={18} label="none" />{" "}
            {out[side].length === 0 ? (
              <span className="muted">None of the regulars</span>
            ) : (
              <ul className="out-list">
                {named.map((p, i) => (
                  <li key={p.id ?? i}>
                    <PlayerName id={p.id} name={p.name ?? "Unknown"} />{" "}
                    <span className="muted small">
                      {GROUP_LABELS[p.pos] ?? p.pos}, started {Math.round(p.rate * 100)}% lately ·{" "}
                      <span title="What his absence does to his team's predicted margin">{signed(p.value)} pts</span>
                    </span>{" "}
                    <StatusPill status={p.status === "Not on the roster" ? null : p.status} />
                    {p.status === "Not on the roster" && <span className="muted small"> no longer on the roster</span>}
                  </li>
                ))}
                {rest.length > 0 && (
                  <li className="muted small">
                    {named.length ? "Plus " : ""}{rest.length} occasional starter{rest.length === 1 ? "" : "s"} · {signed(restPts)} pts
                  </li>
                )}
              </ul>
            )}
          </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "back Dec 20"; the year too when it isn't the game's ("Oct 1, 2027"). */
/** "Starting quarterbacks": who the forecast has under center, his rating, and who he replaces. */
export function Starters({ qbs, home, away }: { qbs: { home: QbLine | null; away: QbLine | null } | null; home: string; away: string }) {
  if (!qbs) return null;
  return (
    <div className="starters">
      <h3>Starting quarterbacks</h3>
      <ul>
        {([["away", away], ["home", home]] as const).map(([side, abbr]) => {
          const q = qbs[side];
          return (
            <li key={side}>
              <TeamMark abbr={abbr} size={18} label="none" />{" "}
              {q ? (
                <>
                  <strong>{q.id ? <PlayerName id={q.id} name={q.name} /> : (q.name ?? "Unknown backup")}</strong>{" "}
                  <span className="muted small" title="His offense's points per game with him, against an average quarterback">
                    {signed(q.value)} pts{q.new ? " · inexperienced" : ""}
                  </span>
                  {q.usual_id && (
                    <div className="muted small starter-change">
                      In for <PlayerName id={q.usual_id} name={q.usual_name ?? "the usual starter"} />
                      {q.reason === "not on the roster" ? ", no longer on the roster" : <>, listed <StatusPill status={q.usual_status ?? null} /></>}
                    </div>
                  )}
                </>
              ) : (
                <span className="muted">Not known</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function returnLabel(date: string, gameDate: string): string {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = date.slice(0, 4) === gameDate.slice(0, 4);
  return `back ${d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" })}`;
}

/** Most serious first. */
const STATUS_ORDER = ["Out", "Injured Reserve", "Physically Unable to Perform", "Suspension", "Doubtful", "Questionable", "Day-To-Day", "Probable"];
const rank = (s: string | null) => {
  const i = STATUS_ORDER.indexOf(s ?? "");
  return i < 0 ? STATUS_ORDER.length : i;
};
/** Skill positions first: they move lines the most. */
const POS_ORDER = ["QB", "RB", "WR", "TE", "OT", "G", "C", "OL", "DE", "DT", "LB", "CB", "S", "K", "P", "LS"];
const posRank = (p: string | null | undefined) => {
  const i = POS_ORDER.indexOf(p ?? "");
  return i < 0 ? POS_ORDER.length : i;
};

/** One team's injury report: everyone listed, most serious status first, quarterbacks on top. */
export function TeamInjuries({ team, injuries, gameDate }: { team: string; injuries: Injury[]; gameDate: string }) {
  const rows = [...injuries].sort((a, b) => rank(a.status) - rank(b.status) || posRank(a.pos) - posRank(b.pos));
  return (
    <div className="scroll-x">
      <table className="table compact availability">
        <thead>
          <tr>
            <th><TeamMark abbr={team} size={18} label="short" link /></th>
            <th>Pos</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const bits = [r.injury && !sameWord(r.injury, r.status) ? r.injury : null, r.return_date ? returnLabel(r.return_date, gameDate) : null].filter(Boolean);
            return (
              <tr key={r.id ?? i} className={r.pos === "QB" ? "qb-row" : ""}>
                <td><PlayerName id={r.id} name={r.name} /></td>
                <td className="muted">{r.pos ?? ""}</td>
                <td>
                  <StatusPill status={r.status} />
                  {bits.length > 0 && <span className="muted small"> {bits.join(", ")}</span>}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={3} className="muted small">
                Nobody on <Link to={`/team/${team}`}>{team}</Link>'s injury report.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
