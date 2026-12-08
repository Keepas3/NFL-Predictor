import { useState, type ReactNode } from "react";
import type { RosterRow } from "../api";
import { sameWord } from "../format";
import { ColTip, StatusPill } from "./bits";
import { PlayerName } from "./LiveStats";

type SortKey = "jersey" | "name" | "pos" | "age" | "height" | "weight" | "experience" | "college" | "status";

const UNITS: { key: string; title: string }[] = [
  { key: "offense", title: "Offense" },
  { key: "defense", title: "Defense" },
  { key: "specialTeam", title: "Special teams" },
  { key: "injuredReserveOrOut", title: "Injured reserve / out" },
  { key: "suspended", title: "Suspended" },
  { key: "practiceSquad", title: "Practice squad" },
];

/** Positions in the order a depth chart reads. */
const POS_ORDER = ["QB", "RB", "FB", "WR", "TE", "OT", "T", "G", "OG", "C", "OL", "DE", "DT", "NT", "DL", "LB", "ILB", "OLB", "MLB", "CB", "S", "FS", "SS", "DB", "K", "PK", "P", "LS"];

const POSITIONS: Record<string, string> = {
  QB: "Quarterback", RB: "Running back", FB: "Fullback", WR: "Wide receiver", TE: "Tight end", OT: "Offensive tackle", T: "Tackle",
  G: "Guard", OG: "Guard", C: "Center", OL: "Offensive lineman", DE: "Defensive end", DT: "Defensive tackle", NT: "Nose tackle",
  DL: "Defensive lineman", LB: "Linebacker", ILB: "Inside linebacker", OLB: "Outside linebacker", MLB: "Middle linebacker",
  CB: "Cornerback", S: "Safety", FS: "Free safety", SS: "Strong safety", DB: "Defensive back", K: "Kicker", PK: "Kicker", P: "Punter",
  LS: "Long snapper",
};

/** Order of the injury report's words, most serious first; not on the report comes last. */
const STATUS_ORDER = ["Out", "Injured Reserve", "Physically Unable to Perform", "Suspension", "Doubtful", "Questionable", "Day-To-Day", "Probable"];

/** Inches from ESPN's "6' 2\"". */
const inches = (h: string | null) => {
  const m = /(\d+)'\s*(\d+)/.exec(h ?? "");
  return m ? Number(m[1]) * 12 + Number(m[2]) : null;
};
const pounds = (w: string | null) => {
  const m = /(\d+)/.exec(w ?? "");
  return m ? Number(m[1]) : null;
};

/** A team's roster, unit by unit (offense, defense, special teams, then reserve lists), each sortable by any column.
 * Sorted by position, it reads like a depth chart. */
export function RosterTable({ roster }: { roster: RosterRow[] }) {
  const [sort, setSort] = useState<SortKey>("pos");
  const [asc, setAsc] = useState(true);
  const value = (p: RosterRow): number | string | null => {
    switch (sort) {
      case "jersey": return p.jersey && /^\d+$/.test(p.jersey) ? Number(p.jersey) : null;
      case "name": return p.name;
      case "pos": {
        const i = POS_ORDER.indexOf(p.pos ?? "");
        return i < 0 ? POS_ORDER.length : i;
      }
      case "age": return p.age;
      case "height": return inches(p.height);
      case "weight": return pounds(p.weight);
      case "experience": return p.experience;
      case "college": return p.college;
      case "status": return p.status ? (STATUS_ORDER.indexOf(p.status) + 1 || STATUS_ORDER.length + 1) : null;
    }
  };
  const order = (a: RosterRow, b: RosterRow) => {
    const va = value(a), vb = value(b);
    // no value for this column: last, either way
    if (va === null) return vb === null ? 0 : 1;
    if (vb === null) return -1;
    const c = typeof va === "string" ? va.localeCompare(String(vb)) : va - (vb as number);
    return (asc ? c : -c) || Number(a.jersey ?? 999) - Number(b.jersey ?? 999);
  };
  // text columns, positions and the injury report read best A to Z / worst first; numbers, highest first
  const firstAsc = (k: SortKey) => ["name", "pos", "college", "status", "jersey"].includes(k);
  const sortBy = (k: SortKey) => {
    if (k === sort) setAsc(!asc);
    else {
      setSort(k);
      setAsc(firstAsc(k));
    }
  };
  const arrow = (k: SortKey) => (k === sort ? <span className="sort-arrow" aria-hidden>{asc ? "▲" : "▼"}</span> : null);
  const head = (k: SortKey, label: string, tip: ReactNode, className = "") => (
    <th className={className} aria-sort={k === sort ? (asc ? "ascending" : "descending") : undefined}>
      <ColTip label={<>{className.includes("num") ? arrow(k) : null}{label}{className.includes("num") ? null : arrow(k)}</>} tip={tip} onClick={() => sortBy(k)} />
    </th>
  );
  const units = UNITS.map((u) => ({ ...u, players: roster.filter((p) => p.unit === u.key) }))
    .concat([{ key: "other", title: "Other", players: roster.filter((p) => !UNITS.some((u) => u.key === p.unit)) }])
    .filter((u) => u.players.length > 0);

  return (
    <>
      {units.map((u) => (
        <div className="roster-unit" key={u.key}>
          <h3>{u.title} <span className="muted small">{u.players.length}</span></h3>
          <div className="scroll-x">
            <table className="table compact players-table roster-table">
              <thead>
                <tr>
                  {head("jersey", "#", "Jersey number.", "num sticky-1")}
                  {head("name", "Player", "Sort by name. Names open the player's ESPN page.", "sticky-2")}
                  {head("pos", "Pos", "Position. Sorted by position, the list reads like a depth chart: quarterbacks first on offense, linemen first on defense.")}
                  {head("age", "Age", "Age in years.", "num")}
                  {head("height", "Ht", "Height.", "num wide-only")}
                  {head("weight", "Wt", "Weight.", "num wide-only")}
                  {head("experience", "Exp", "Seasons in the NFL before this one (0: a rookie).", "num")}
                  {head("college", "College", "Where he played college football.", "wide-lg")}
                  {head("status", "Status", "Today's injury report, most serious first when sorted: Out, Injured Reserve, Doubtful, Questionable. Blank: not on the report.")}
                </tr>
              </thead>
              <tbody>
                {[...u.players].sort(order).map((p) => (
                  <tr key={p.id}>
                    <td className="num muted sticky-1">{p.jersey ?? ""}</td>
                    <td className="sticky-2 nowrap"><PlayerName id={p.id} name={p.name} /></td>
                    <td title={POSITIONS[p.pos ?? ""] ?? undefined}>{p.pos ?? ""}</td>
                    <td className="num">{p.age ?? ""}</td>
                    <td className="num wide-only nowrap">{p.height ?? ""}</td>
                    <td className="num wide-only nowrap">{p.weight?.replace(" lbs", "") ?? ""}</td>
                    <td className="num">{p.experience === 0 ? "R" : p.experience ?? ""}</td>
                    <td className="wide-lg">{p.college ?? ""}</td>
                    <td className="nowrap">
                      <StatusPill status={p.status} />{" "}
                      <span className="muted small">{sameWord(p.injury, p.status) ? "" : p.injury ?? ""}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {roster.length === 0 && <p className="muted">The roster isn't available right now.</p>}
      <p className="muted small footnote">Tap a column to sort by it; hover or tap its name for what it means. Exp R: a rookie. Roster from ESPN.</p>
    </>
  );
}
