import { useEffect, useId, useState } from "react";
import type { KeyboardEvent, ReactNode, SyntheticEvent } from "react";
import { Link } from "react-router";
import type { TeamInfo } from "../api";
import { useMeta } from "../api";
import { googleGameUrl, highlightsUrl, inkOn, pct } from "../format";

export function useTeams(): Record<string, TeamInfo> {
  const meta = useMeta();
  const out: Record<string, TeamInfo> = {};
  for (const t of meta.data?.teams ?? []) out[t.abbr] = t;
  return out;
}

export function TeamChip({ abbr, link = true, size = "md" }: { abbr: string; link?: boolean; size?: "sm" | "md" | "lg" }) {
  const teams = useTeams();
  const t = teams[abbr];
  const bg = t?.color ? `#${t.color}` : "#666";
  const chip = (
    <span className={`chip chip-${size}`} style={{ background: bg, color: inkOn(t?.color ?? null) }} title={t?.name ?? abbr}>
      {abbr}
    </span>
  );
  return link ? <Link to={`/team/${abbr}`} className="chip-link">{chip}</Link> : chip;
}

// ESPN's logo server, resized on the fly (the full-size files are ~45 KB each).
const LOGOS = "https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl";

/** The team's logo (ESPN's dark-background version in dark mode). Decorative unless `alt` is given,
 * i.e. shown next to the team's name or abbreviation. If the image can't load: the colour chip when the
 * logo stands alone, otherwise a dot in the team colour. */
export function TeamLogo({ abbr, size = 22, alt = "" }: { abbr: string; size?: number; alt?: string }) {
  const [failed, setFailed] = useState(false);
  const teams = useTeams();
  if (failed) {
    if (alt) return <TeamChip abbr={abbr} size="sm" link={false} />;
    const dot = Math.round(size * 0.6);
    return <span className="logo-dot" style={{ width: dot, height: dot, background: teams[abbr]?.color ? `#${teams[abbr].color}` : "var(--axis)" }} />;
  }
  const px = size > 32 ? 160 : 64; // two fixed sizes, so the browser cache is shared across pages
  const src = (dir: string) => `${LOGOS}/${dir}/${abbr.toLowerCase()}.png&w=${px}&h=${px}`;
  return (
    <picture className="team-logo" style={{ width: size, height: size }}>
      <source media="(prefers-color-scheme: dark)" srcSet={src("500-dark")} />
      <img src={src("500")} width={size} height={size} alt={alt} loading="lazy" onError={() => setFailed(true)} />
    </picture>
  );
}

/** Logo plus a label: the abbreviation ("KC"), short name ("Chiefs"), full name, or nothing.
 * `link` makes it go to the team's page. The full name shows on hover. */
export function TeamMark({ abbr, size = 20, label = "abbr", link = false, className = "" }: {
  abbr: string;
  size?: number;
  label?: "abbr" | "short" | "full" | "none";
  link?: boolean;
  className?: string;
}) {
  const teams = useTeams();
  const t = teams[abbr];
  const text = label === "abbr" ? abbr : label === "short" ? (t?.short ?? abbr) : label === "full" ? (t?.name ?? abbr) : null;
  const props = { className: `team-mark ${className}`, title: t?.name ?? abbr, "aria-label": text ? undefined : (t?.name ?? abbr) };
  const inner = (
    <>
      <TeamLogo abbr={abbr} size={size} />
      {text && <span className="team-mark-text">{text}</span>}
    </>
  );
  return link ? <Link to={`/team/${abbr}`} {...props}>{inner}</Link> : <span {...props}>{inner}</span>;
}

const TIP_WIDTH = 240;
/** Closes whichever column tip is open, so only one shows at a time. */
let closeOpenTip: (() => void) | null = null;

/** A column heading that explains itself: on hover, on tap (it takes focus) and on keyboard focus.
 * The box is fixed-positioned so scrolling tables don't clip it; Escape or scrolling closes it.
 * With `onClick` it is a button (a sortable column). */
export function ColTip({ label, tip, onClick }: { label: ReactNode; tip: ReactNode; onClick?: () => void }) {
  const id = useId();
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const show = (e: SyntheticEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const left = Math.min(Math.max(r.left + r.width / 2 - TIP_WIDTH / 2, 8), window.innerWidth - TIP_WIDTH - 8);
    if (closeOpenTip && closeOpenTip !== hide) closeOpenTip();
    closeOpenTip = hide;
    setPos({ left, top: r.bottom + 6 });
  };
  function hide() {
    setPos(null);
  }
  useEffect(() => {
    if (!pos) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [pos]);
  const props = {
    "aria-describedby": id,
    onMouseEnter: show,
    onMouseLeave: hide,
    onFocus: show,
    onBlur: hide,
    onKeyDown: (e: KeyboardEvent) => e.key === "Escape" && hide(),
  };
  const box = (
    <span id={id} role="tooltip" className="col-tip-text" hidden={!pos} style={pos ? { ...pos, width: TIP_WIDTH } : undefined}>
      {tip}
    </span>
  );
  return onClick ? (
    <button type="button" className="col-tip col-tip-btn" onClick={onClick} {...props}>
      {label}
      {box}
    </button>
  ) : (
    <span className="col-tip" tabIndex={0} {...props}>
      {label}
      {box}
    </span>
  );
}

export function TeamName({ abbr }: { abbr: string }) {
  const teams = useTeams();
  return <>{teams[abbr]?.short ?? abbr}</>;
}

/** Two-sided bar: away share on the left, home share on the right. Only the favourite
 * wears its team colour (two teams' colours often clash); the other side is neutral. */
/** `link`: each side names its team and opens the team's page (not inside a card, which is one big link). */
export function WinBar({ pHome, away, home, link = false }: { pHome: number; away: string; home: string; link?: boolean }) {
  const teams = useTeams();
  const fav = pHome >= 0.5 ? home : away;
  const favColor = teams[fav]?.color ? `#${teams[fav].color}` : "var(--series-1)";
  const awayColor = fav === away ? favColor : "var(--neutral-bar)";
  const homeColor = fav === home ? favColor : "var(--neutral-bar)";
  const mark = (abbr: string) => (link ? <TeamMark abbr={abbr} size={20} label="short" link /> : <TeamLogo abbr={abbr} size={16} />);
  return (
    <div className={`winbar ${link ? "winbar-linked" : ""}`} role={link ? undefined : "img"} aria-label={link ? undefined : `${away} ${pct(1 - pHome)}, ${home} ${pct(pHome)}`}>
      <div className="winbar-labels">
        <span className={pHome < 0.5 ? "fav" : ""}>{mark(away)} {pct(1 - pHome)}</span>
        <span className={pHome >= 0.5 ? "fav" : ""}>{pct(pHome)} {mark(home)}</span>
      </div>
      <div className="winbar-track">
        <div style={{ width: `${(1 - pHome) * 100}%`, background: awayColor }} />
        <div style={{ width: `${pHome * 100}%`, background: homeColor }} />
      </div>
    </div>
  );
}

export function LockBadge({ lock }: { lock: "early" | "final" | null }) {
  if (!lock) return null;
  const title =
    lock === "final"
      ? "Locked 75 to 5 minutes before kickoff, after the inactive players are named. This is the forecast that gets graded."
      : "Locked up to 24 hours before kickoff. Graded only if the final lock was missed.";
  return (
    <span className={`badge badge-${lock}`} title={title}>
      {lock === "final" ? "Locked" : "Early lock"}
    </span>
  );
}

export function GradeMark({ correct }: { correct: boolean | null }) {
  if (correct === null) return <span className="grade grade-tie" title="The game ended in a tie: half right either way">= Tie</span>;
  return correct ? (
    <span className="grade grade-good" title="Picked the winner">✓ Right</span>
  ) : (
    <span className="grade grade-bad" title="Picked the loser">✗ Wrong</span>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <div className="muted pad">{what}…</div>;
}

export function Failed({ error }: { error: unknown }) {
  return <div className="error pad">Couldn't load this ({String((error as Error)?.message ?? error)}).</div>;
}

export function StatusPill({ status }: { status: string | null }) {
  if (!status) return null;
  const s = status.toLowerCase();
  const cls = s === "out" || s === "suspension" || s.includes("reserve") || s.includes("physically unable")
    ? "critical"
    : s === "doubtful" ? "serious" : "warning";
  const icon = cls === "critical" ? "✕" : "!";
  return (
    <span className={`status status-${cls}`}>
      <span aria-hidden>{icon}</span> {status}
    </span>
  );
}

/** A conference to filter by: "" (both), "AFC" or "NFC", as teams.json spells them. */
export type Conference = "" | "AFC" | "NFC";
export const asConference = (v: string | null): Conference => (v === "AFC" || v === "NFC" ? v : "");

/** Both conferences / AFC / NFC, as a dropdown like the other filters. */
export function ConferenceSwitch({ value, onChange }: { value: Conference; onChange: (c: Conference) => void }) {
  return (
    <select aria-label="Conference" value={value} onChange={(e) => onChange(asConference(e.target.value))}>
      <option value="">Both conferences</option>
      <option value="AFC">AFC</option>
      <option value="NFC">NFC</option>
    </select>
  );
}

/** A record ("9-3", "8-3-1", or wins, losses and ties apart): wins in green, losses in red, ties grey. */
export function WinLoss({ record, wins, losses, ties }: { record?: string | null; wins?: string | number; losses?: string | number; ties?: string | number | null }) {
  const [w, l, t] = record ? record.split("-") : [wins, losses, ties];
  if (w === undefined || l === undefined) return <>{record ?? ""}</>;
  const tied = t !== undefined && t !== null && Number(t) > 0;
  return (
    <span className="record" aria-label={`${w} wins, ${l} losses${tied ? `, ${t} ${Number(t) === 1 ? "tie" : "ties"}` : ""}`}>
      <span className="rec-w">{w}</span><span className="rec-sep">-</span><span className="rec-l">{l}</span>
      {tied && <><span className="rec-sep">-</span><span className="rec-t">{t}</span></>}
    </span>
  );
}

/** "▶ Highlights": a YouTube search for a finished game's highlights, opened in a new tab.
 * `compact`: just the icon and a short word, for tiles and tables. */
export function HighlightsLink({ away, home, date, compact = false, className = "" }: { away: string; home: string; date: string; compact?: boolean; className?: string }) {
  const teams = useTeams();
  const name = (abbr: string) => teams[abbr]?.short ?? abbr;
  return (
    <a
      href={highlightsUrl(name(away), name(home), date)}
      target="_blank"
      rel="noopener noreferrer"
      className={`highlights-link ${className}`}
      title={`Search YouTube for ${name(away)} at ${name(home)} highlights`}
    >
      <span className="highlights-icon" aria-hidden>▶</span>
      {compact ? "Highlights" : "Watch highlights on YouTube"}
    </a>
  );
}

/** "More on Google": a Google search for the game, whose answer is Google's own game card
 * (score, stats, news), opened in a new tab. */
export function GoogleLink({ away, home, date }: { away: string; home: string; date: string }) {
  const teams = useTeams();
  const name = (abbr: string) => teams[abbr]?.short ?? abbr;
  return (
    <a
      href={googleGameUrl(name(away), name(home), date)}
      target="_blank"
      rel="noopener noreferrer"
      className="highlights-link"
      title={`Search Google for ${name(away)} vs ${name(home)}`}
    >
      <span className="google-icon" aria-hidden>G</span>
      More on Google
    </a>
  );
}

/** The ways out to other sites for a game: Google always, YouTube highlights once it's over. */
export function GameLinksOut({ away, home, date, finished }: { away: string; home: string; date: string; finished: boolean }) {
  return (
    <div className="links-out">
      <GoogleLink away={away} home={home} date={date} />
      {finished && <HighlightsLink away={away} home={home} date={date} />}
    </div>
  );
}

/** A section that folds away, remembered on this device under `key`; open unless folded before. */
export function useFold(key: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== "0");
  return [
    open,
    () => {
      localStorage.setItem(key, open ? "0" : "1");
      setOpen(!open);
    },
  ];
}
