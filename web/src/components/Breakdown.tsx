import { Link } from "react-router";
import type { Injury, Step } from "../api";
import { sameWord } from "../format";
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

/** "back Dec 20"; the year too when it isn't the game's ("Oct 1, 2027"). */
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
