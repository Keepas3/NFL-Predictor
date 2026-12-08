// Formatting and date helpers. NFL dates are US Eastern dates of kickoff (as ESPN files them).

export function etDate(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function longDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

export function tipTime(iso: string | null): string {
  if (!iso) return "TBD";
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function dateTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function pct(p: number | null | undefined, digits = 0): string {
  if (p === null || p === undefined || Number.isNaN(p)) return "–";
  return `${(p * 100).toFixed(digits)}%`;
}

export function signed(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || Number.isNaN(x)) return "–";
  const v = x.toFixed(digits);
  if (Number(v) === 0) return (0).toFixed(digits); // rounds to zero: no sign, never "−0.0"
  return x > 0 ? `+${v}` : `−${v.slice(1)}`;
}

/** Spread in betting notation from the home team's predicted margin: "KC -3.5" or "pick'em". */
export function spreadLabel(home: string, away: string, margin: number): string {
  const rounded = Math.round(margin * 2) / 2;
  if (rounded === 0) return "Pick'em";
  return rounded > 0 ? `${home} -${rounded.toFixed(1)}` : `${away} -${(-rounded).toFixed(1)}`;
}

/** A spread in words: "Chiefs by 3.5 points" (`name` gives a team's name to use). */
export function spreadWords(home: string, away: string, margin: number, name: (abbr: string) => string = (a) => a): string {
  const r = Math.round(Math.abs(margin) * 2) / 2;
  if (r === 0) return "Even: neither team favoured";
  return `${name(margin > 0 ? home : away)} by ${r % 1 ? r.toFixed(1) : r} point${r === 1 ? "" : "s"}`;
}

/** A total in words: "about 44 points between them". */
export function totalWords(total: number): string {
  return `about ${Math.round(total)} points between them`;
}

/** What the spread and total columns mean, for their tips. */
export const SPREAD_TIP = "The predicted winning margin, written like a betting line: the favourite gets the minus sign, so KC -3.5 means Kansas City by about 3 or 4 points. Pick'em means too close to call.";
export const TOTAL_TIP = "O/U is short for over/under: the predicted points both teams score together. If the final scores add up to more, the game went over; fewer, under.";

/** Text color (near-black or white) readable on a team color. */
export function inkOn(hex: string | null): string {
  if (!hex) return "#fff";
  const n = parseInt(hex.replace("#", ""), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.6 ? "#191919" : "#ffffff";
}

/** Evenly spaced whole-number axis ticks (step 1, 2, 5, 10, ...) covering lo..hi, about `target` of them. */
export function niceTicks(lo: number, hi: number, target = 5): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  if (hi - lo < 1) { lo = Math.floor(lo); hi = lo + 1; }
  const raw = (hi - lo) / Math.max(target - 1, 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, ([1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag));
  const ticks: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + 1e-9; v += step) ticks.push(Math.round(v));
  return ticks;
}

/** "Suspension" next to a "Suspension" status says nothing new. */
export function sameWord(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function num(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || Number.isNaN(x)) return "–";
  return x.toFixed(digits);
}

/** ESPN's text values use a hyphen for minus (and "-" for "no games back"). */
export function minus(s: string | number | null | undefined): string {
  const v = s === null || s === undefined ? "" : String(s);
  return v === "-" ? "–" : v.replace(/^-/, "−");
}

/** "Today", "Tomorrow", "Yesterday", or a short weekday and date ("Sat, Dec 6"). */
export function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === shiftDate(today, 1)) return "Tomorrow";
  if (date === shiftDate(today, -1)) return "Yesterday";
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** Short weekday ("Thu") for dates within the coming week, else a short date. */
export function weekdayOrDate(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === shiftDate(today, 1)) return "Tmrw";
  if (date > today && date < shiftDate(today, 7)) {
    return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
  }
  return shortDate(date);
}

/** Share of games won as a whole percentage, a tie counting as half a win: 9-3 -> "75%", 8-3-1 -> "71%". */
export function winPct(wins: string | number, losses: string | number, ties: string | number | null = 0): string {
  const w = Number(wins), l = Number(losses), t = Number(ties ?? 0) || 0;
  if (!Number.isFinite(w) || !Number.isFinite(l) || w + l + t === 0) return "–";
  return `${Math.round((100 * (w + t / 2)) / (w + l + t))}%`;
}

/** A record as text: "9-3", or "8-3-1" once there is a tie. */
export function recordText(wins: string | number, losses: string | number, ties: string | number | null = 0): string {
  return Number(ties ?? 0) > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

/** ESPN's streak ("W3", "L1", "T1") as a result and a count, or null when there isn't one. */
export function parseStreak(s: string | null | undefined): { result: "W" | "L" | "T"; n: number } | null {
  const m = /^([WLT])(\d+)$/.exec((s ?? "").trim().toUpperCase());
  return m && Number(m[2]) > 0 ? { result: m[1] as "W" | "L" | "T", n: Number(m[2]) } : null;
}

/** The Sunday a date's week starts on. */
export function weekStart(date: string): string {
  return shiftDate(date, -new Date(`${date}T12:00:00Z`).getUTCDay());
}

/** The first of the month `months` away from a date's month: ("2026-12-07", 1) -> "2027-01-01". */
export function addMonths(date: string, months: number): string {
  const d = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** A month as calendar weeks, Sunday first; days of the next and previous months are null. */
export function monthGrid(date: string): (string | null)[][] {
  const first = `${date.slice(0, 7)}-01`;
  const next = addMonths(first, 1);
  const weeks: (string | null)[][] = [];
  for (let start = weekStart(first); start < next; start = shiftDate(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const d = shiftDate(start, i);
      return d >= first && d < next ? d : null;
    }));
  }
  return weeks;
}

/** An NFL season is named by the year it starts: the 2026 season ends with the Super Bowl in February 2027. */
export function seasonLabel(season: number): string {
  return String(season);
}

/** How one side's points compare with the other's, as a class: green ahead, red behind, grey level.
 * Forecasts are compared as shown, rounded to whole points. */
export function ptsClass(mine: number | null | undefined, other: number | null | undefined): string {
  if (mine == null || other == null || Number.isNaN(mine) || Number.isNaN(other)) return "";
  const a = Math.round(mine), b = Math.round(other);
  return a > b ? "pts-win" : a < b ? "pts-lose" : "pts-tie";
}

/** A Google search for one game ("Rams vs Chiefs December 6, 2026"): Google answers it with its own game
 * card (score, box score, news), before, during and after the game. */
export function googleGameUrl(away: string, home: string, date: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(`${away} vs ${home} ${longDay(date)}`)}`;
}

const longDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A YouTube search for a finished game's highlights, worded like the NFL's own video titles:
 * "Rams vs. Chiefs game highlights December 6, 2026". */
export function highlightsUrl(away: string, home: string, date: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${away} vs. ${home} game highlights ${longDay(date)}`)}`;
}

/** "just now", "12 min ago", "3h ago", "2d ago", then the date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.round((now - Date.parse(iso)) / 60_000);
  if (Number.isNaN(mins)) return "";
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)}h ago`;
  if (mins < 7 * 24 * 60) return `${Math.floor(mins / (24 * 60))}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
