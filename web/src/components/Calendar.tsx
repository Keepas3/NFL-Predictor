import { useState } from "react";
import { addMonths, longDate, monthGrid, shiftDate, shortDate, weekStart } from "../format";

/** How a list of games is laid out: a day (the home page: a few days as tabs), or a calendar week or month. */
export type CalendarView = "days" | "week" | "month";

/** The day page's address, keeping the calendar open when one is. */
export function dayHref(date: string, view: CalendarView = "days") {
  return `/day/${date}${view === "days" ? "" : `?view=${view}`}`;
}

/** The Days / Week / Month switch. `single`: the first option shows one day ("Day"), not a few.
 * `first`: a label of its own for the first option (the home page's "NFL week"). */
export function ViewSwitch({ view, onChange, single = false, first }: { view: CalendarView; onChange: (v: CalendarView) => void; single?: boolean; first?: string }) {
  return (
    <div className="seg" role="group" aria-label="Show games by">
      {(["days", "week", "month"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)}>
          {v === "days" ? (first ?? (single ? "Day" : "Days")) : v === "week" ? "7 days" : "Month"}
        </button>
      ))}
    </div>
  );
}

/** A week or a month of the season, each day with its number of games; picking one shows its games below. */
export function Calendar({ view, count, first, last, today, selected, onPick }: {
  view: "week" | "month";
  count: Map<string, number | null>;
  first: string;
  last: string;
  today: string;
  selected: string | null;
  onPick: (date: string) => void;
}) {
  // the week or month on screen: the picked day's, and it follows the pick when that moves elsewhere
  const [cursor, setCursor] = useState(selected ?? today);
  const [followed, setFollowed] = useState(selected);
  if (selected !== followed) {
    setFollowed(selected);
    if (selected) setCursor(selected);
  }
  const weeks = view === "week" ? [Array.from({ length: 7 }, (_, i) => shiftDate(weekStart(cursor), i))] : monthGrid(cursor);
  const shown = weeks.flat().filter((d): d is string => !!d);
  const step = (dir: -1 | 1) => setCursor(view === "week" ? shiftDate(weekStart(cursor), 7 * dir) : addMonths(cursor, dir));
  const title = view === "week"
    ? `${shortDate(shown[0])} – ${shortDate(shown[shown.length - 1])}`
    : new Date(`${cursor.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekdays = weeks[0].map((_, i) => new Date(Date.UTC(2026, 11, 6 + i, 12)).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }));
  return (
    <div className={`calendar cal-${view}`}>
      <div className="cal-nav">
        <button type="button" className="cal-step" onClick={() => step(-1)} disabled={shown[0] <= first} aria-label={`Previous ${view}`}>‹</button>
        <span className="cal-title">{title}</span>
        <button type="button" className="cal-step" onClick={() => step(1)} disabled={shown[shown.length - 1] >= last} aria-label={`Next ${view}`}>›</button>
      </div>
      <div className="cal-grid" role="grid">
        {weekdays.map((w) => <div className="cal-weekday" key={w}>{w}</div>)}
        {weeks.flat().map((d, i) => {
          if (!d) return <div key={`pad-${i}`} className="cal-pad" />;
          const n = count.get(d);
          const has = n === null || (n ?? 0) > 0;
          return (
            <button
              key={d}
              type="button"
              className={`cal-day ${d === selected ? "active" : ""} ${d === today ? "today" : ""} ${has ? "" : "none"}`}
              disabled={!has}
              aria-pressed={d === selected}
              aria-label={`${longDate(d)}: ${n ? `${n} games` : n === null ? "games scheduled" : "no games"}`}
              onClick={() => onPick(d)}
            >
              <span className="cal-num">{Number(d.slice(8))}</span>
              {n ? (
                <span className="cal-count">{n}<span className="cal-count-word"> {n === 1 ? "game" : "games"}</span></span>
              ) : n === null ? (
                <span className="cal-dot" title="Games scheduled" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
