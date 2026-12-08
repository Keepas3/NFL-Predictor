import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import type { Division, FormGame, GameSummary, NextGame, StandingRow } from "../api";
import { NotFound, useDay, useDaysIndex, useMeta, usePastStandings, useStandings, useWeek } from "../api";
import { Calendar, dayHref, ViewSwitch, type CalendarView } from "../components/Calendar";
import { pastGameLink, SeasonSelect, useSeasonParam } from "../components/seasons";
import { NewsSection } from "../components/News";
import {
  asConference, ColTip, ConferenceSwitch, Failed, GradeMark, HighlightsLink, LockBadge, Loading, useFold, TeamLogo, TeamMark, TeamName, WinLoss,
} from "../components/bits";
import { etDate, longDate, minus, num, parseStreak, pct, ptsClass, shortDate, SPREAD_TIP, spreadLabel, TOTAL_TIP, tipTime, weekdayOrDate, winPct } from "../format";
import { mergeLive, useLiveScoreboard } from "../live";

/** The home page: the news, this NFL week's games, then the standings by division.
 * There is no Games tab in the menu: this section is the way in to every week and day. */
export function HomePage() {
  const meta = useMeta();
  return (
    <section className="home">
      <h1>NFL {meta.data?.season_label ?? ""}</h1>
      <NewsSection />
      <UpcomingGames />
      <Standings />
    </section>
  );
}

/** "Thu Dec 10 · Sun Dec 13 · Mon Dec 14": the days of a week that have games. */
export function weekDays(dates: string[]): string {
  return dates
    .map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace(",", ""))
    .join(" · ");
}

const weekKey = (w: { season_type: number; week: number }) => `${w.season_type}-${w.week}`;

function UpcomingGames() {
  const index = useDaysIndex();
  const today = etDate();
  const all = index.data?.days ?? [];
  const weeks = (index.data?.weeks ?? []).filter((w) => w.dates.length > 0);
  const count = new Map(all.map((d) => [d.date, d.games]));
  const [view, setView] = useState<CalendarView>("days");
  const [pickedWeek, setPickedWeek] = useState<string | null>(null);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  // open on the week now on (or the next one); any other is a click away
  const current = index.data?.current_week ?? null;
  const fallbackWeek = (current && weeks.find((w) => weekKey(w) === weekKey(current))) ?? weeks[weeks.length - 1];
  const week = weeks.find((w) => weekKey(w) === pickedWeek) ?? fallbackWeek;
  const at = week ? weeks.indexOf(week) : -1;
  const weekFile = useWeek(view === "days" && week ? week : null);
  // a calendar view: one day at a time
  const firstUpcoming = all.find((d) => d.date >= today && (d.games ?? 0) > 0)?.date ?? all[all.length - 1]?.date ?? null;
  const day = pickedDay && count.has(pickedDay) ? pickedDay : firstUpcoming;
  const dayFile = useDay(view !== "days" ? day : null);
  // shown or folded away (remembered on this device); folded, nothing polls for live scores
  const [open, toggle] = useFold("games-open");
  const listed = (view === "days" ? weekFile.data?.games : dayFile.data?.games) ?? [];
  const liveDates = [...new Set(listed.filter((g) => g.state !== "post").map((g) => g.date))].filter((d) => d <= today);
  const live = useLiveScoreboard(open && liveDates.length ? liveDates : null, listed);
  const games = listed.map((g) => mergeLive(g, live.data?.get(g.id)));
  const loading = view === "days" ? weekFile.isLoading : dayFile.isLoading;
  const error = view === "days" ? weekFile.error : dayFile.error;
  const nextWeek = weeks.find((w) => w.dates[0] >= today);

  return (
    <div className="section">
      <div className="section-head">
        <h2>
          <button type="button" className="fold" aria-expanded={open} aria-controls="games-body" onClick={toggle} title={open ? "Hide games" : "Show games"}>
            <span className="fold-chevron" aria-hidden>▾</span>Games
          </button>
        </h2>
        <div className="games-tools">
          {open ? (
            <>
              <ViewSwitch view={view} onChange={setView} first="NFL week" />
              <Link to={view !== "days" && day ? dayHref(day, view) : "/games"} className="small wide-only">Any date or past season →</Link>
            </>
          ) : (
            nextWeek && <span className="muted small">{nextWeek.label}: {weekDays(nextWeek.dates)}</span>
          )}
        </div>
      </div>
      {open && (
        <div id="games-body">
          {index.isLoading && <Loading what="Loading games" />}
          {index.error && <Failed error={index.error} />}
          {index.data && view === "days" && !week && <p className="muted">No games on the schedule yet. <Link to="/games">Browse by date</Link></p>}
          {view === "days" && week && (
            <div className="week-nav">
              <button type="button" className="cal-step" disabled={at <= 0} onClick={() => setPickedWeek(weekKey(weeks[at - 1]))} aria-label="Previous week">‹</button>
              <div className="week-title">
                <select aria-label="NFL week" value={weekKey(week)} onChange={(e) => setPickedWeek(e.target.value)}>
                  {weeks.map((w) => <option key={weekKey(w)} value={weekKey(w)}>{w.label}</option>)}
                </select>
                <span className="muted small week-days">{weekDays(week.dates)}</span>
              </div>
              <button type="button" className="cal-step" disabled={at >= weeks.length - 1} onClick={() => setPickedWeek(weekKey(weeks[at + 1]))} aria-label="Next week">›</button>
            </div>
          )}
          {view !== "days" && all.length > 0 && (
            <>
              <Calendar key={view} view={view} count={count} first={all[0].date} last={all[all.length - 1].date} today={today} selected={day} onPick={setPickedDay} />
              {day && (
                <h3 className="cal-picked">
                  {longDate(day)}
                  <Link to={dayHref(day, view)} className="small">Open the day →</Link>
                </h3>
              )}
            </>
          )}
          {loading && <Loading what="Loading games" />}
          {error && !(error instanceof NotFound) && <Failed error={error} />}
          {games.length > 0 && <GamesTable games={games} byDay={view === "days"} />}
          {games.length > 0 && (
            <p className="muted small">
              Forecasts update with each injury report until they lock 75 to 5 minutes before kickoff. Click a game's time for
              the reasons behind its number and the box score, or a team for its page.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** A list of games as a table; `byDay` puts each day's games under its own heading row. */
export function GamesTable({ games, byDay }: { games: GameSummary[]; byDay: boolean }) {
  const anyStarted = games.some((g) => g.state !== "pre" && !g.postponed);
  const order = { in: 0, pre: 1, post: 2 } as const;
  const days = byDay ? [...new Set(games.map((g) => g.date))].sort() : [games[0]?.date];
  const cols = anyStarted ? 8 : 7;
  return (
    <div className="scroll-x">
      <table className="table compact games-table">
        <thead>
          <tr>
            <th><ColTip label="Time" tip="Kickoff time, in your time zone. Once a game starts: the quarter and clock, then Final." /></th>
            <th><ColTip label="Game" tip="Away team first, home team second (on phones, the away team is on top). Click a team for its page; click the time or the forecast for the game." /></th>
            {anyStarted && <th className="num"><ColTip label="Score" tip="The live or final score, away team first." /></th>}
            <th className="num"><ColTip label="Forecast" tip="Our predicted final score, away team first." /></th>
            <th><ColTip label={<><span className="wide-only">Win chance</span><span className="narrow-only">Win</span></>} tip="The team we favour, and its chance to win." /></th>
            <th className="num wide-only"><ColTip label="Spread" tip={SPREAD_TIP} /></th>
            <th className="num wide-only"><ColTip label="Total" tip={TOTAL_TIP} /></th>
            <th className="wide-only" aria-label="Lock or result" />
          </tr>
        </thead>
        {days.map((d) => (
          <tbody key={d}>
            {byDay && (
              <tr className="date-row">
                <th colSpan={cols} scope="colgroup">{longDate(d)}</th>
              </tr>
            )}
            {games
              .filter((g) => !byDay || g.date === d)
              .sort((a, b) => (byDay ? (a.tip ?? "").localeCompare(b.tip ?? "") : order[a.state] - order[b.state] || (a.tip ?? "").localeCompare(b.tip ?? "")))
              .map((g) => <GameRow key={g.id} g={g} showScore={anyStarted} />)}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** A team in the games table: opens the team's page. Logo and nickname ("Chiefs"); logo and abbreviation on phones. */
function MatchupSide({ abbr }: { abbr: string }) {
  return (
    <Link to={`/team/${abbr}`} className="team-mark team-link">
      <TeamLogo abbr={abbr} size={20} />
      <span className="wide-only team-mark-text"><TeamName abbr={abbr} /></span>
      <span className="narrow-only team-mark-text">{abbr}</span>
    </Link>
  );
}

/** "20–27" on one line; on phones the two numbers stack beside the stacked teams. */
function Pair({ away, home }: { away: number; home: number }) {
  return (
    <span className="pair">
      <span className={ptsClass(away, home)}>{num(away, 0)}</span>
      <span className="pair-sep rec-sep">-</span>
      <span className={ptsClass(home, away)}>{num(home, 0)}</span>
    </span>
  );
}

function GameRow({ g, showScore }: { g: GameSummary; showScore: boolean }) {
  const f = g.forecast;
  const started = g.state !== "pre" && !g.postponed;
  const fav = f ? (f.p_home >= 0.5 ? g.home : g.away) : null;
  const status = g.postponed ? "Postponed" : g.state === "pre" ? tipTime(g.tip) : g.detail ?? (g.state === "post" ? "Final" : "Live");
  // the time and the numbers open the game; the teams open their own pages
  const toGame = (children: ReactNode, label?: string) =>
    g.has_page ? <Link to={`/game/${g.id}`} className="game-link" aria-label={label}>{children}</Link> : children;
  return (
    <tr>
      <td className={`nowrap status-cell ${g.state === "in" ? "live-dot" : "muted"}`}>
        {toGame(<>{status}{g.has_page && <span className="game-link-arrow" aria-hidden> ›</span>}</>, `${status}: ${g.away} at ${g.home}, game details`)}
      </td>
      <td className="nowrap">
        <span className="matchup-teams">
          <MatchupSide abbr={g.away} />
          <span className="muted at"> {g.neutral ? "vs" : "@"} </span>
          <MatchupSide abbr={g.home} />
        </span>
        {g.note && <span className="muted small game-note"> {g.note}</span>}
      </td>
      {showScore && (
        <td className="num score-cell">{started && g.away_pts !== null && g.home_pts !== null ? toGame(<Pair away={g.away_pts} home={g.home_pts} />) : ""}</td>
      )}
      <td className="num">{f ? toGame(<Pair away={f.away_pts} home={f.home_pts} />) : "–"}</td>
      <td className="nowrap">
        {f && fav ? <><TeamMark abbr={fav} size={18} className="fav-mark" link /> {pct(Math.max(f.p_home, 1 - f.p_home))}</> : <span className="muted">–</span>}
      </td>
      <td className="num wide-only">{f ? spreadLabel(g.home, g.away, f.margin) : "–"}</td>
      <td className="num wide-only">{f ? num(f.total, 1) : "–"}</td>
      <td className="wide-only nowrap">
        {g.grade ? <GradeMark correct={g.grade.correct} /> : <LockBadge lock={g.lock} />}
        {g.state === "post" && !g.postponed && <> <HighlightsLink away={g.away} home={g.home} date={g.date} compact /></>}
      </td>
    </tr>
  );
}

function Standings() {
  const { past, current, seasons, setSeason } = useSeasonParam();
  const now = useStandings();
  const old = usePastStandings(past?.season ?? null);
  const standings = past ? old : now;
  const [params, setParams] = useSearchParams();
  const conf = asConference(params.get("conf"));
  const setConf = (c: string) => {
    const next = new URLSearchParams(params);
    if (c) next.set("conf", c);
    else next.delete("conf");
    setParams(next, { replace: true });
  };
  const today = etDate();
  const season = past?.season ?? null;
  const conferences = (standings.data?.conferences ?? []).filter((c) => !conf || (c.abbr ?? c.name) === conf);
  return (
    <>
      <div className="section-head standings-head">
        <h2 className="page-section">{past ? `${past.label} final standings` : "Standings"}</h2>
        <div className="filters">
          <ConferenceSwitch value={conf} onChange={setConf} />
          <SeasonSelect value={season} seasons={seasons} current={current} onChange={setSeason} label="Standings season" />
        </div>
      </div>
      {standings.isLoading && <Loading what="Loading standings" />}
      {standings.error && <Failed error={standings.error} />}
      {standings.data && (
        <p className="muted small swipe-hint narrow-only">
          Swipe a table sideways for each team's {past ? "playoff finish" : "next game"}.
        </p>
      )}
      {conferences.map((c) => (
        <div className="section" key={c.name}>
          <h3 className="conf-title">{c.abbr ?? c.name}{c.abbr && c.name !== c.abbr && <span className="muted small"> {c.name}</span>}</h3>
          {c.divisions.map((d) => <DivisionTable key={d.name} d={d} today={today} season={season} />)}
        </div>
      ))}
      {standings.data && (
        <p className="muted small legend">
          # is the seed in the conference: the four division winners are 1 to 4, the three best other teams 5 to 7, and those seven
          make the playoffs. A tie counts as half a win.
          {past
            ? " Form: last five regular-season games, oldest on the left. Playoffs: how far the team went. Final standings from ESPN."
            : " Form: last five games, oldest on the left. Next: this team's chance to win its next game. Standings from ESPN."}
        </p>
      )}
    </>
  );
}

function DivisionTable({ d, today, season }: { d: Division; today: string; season: number | null }) {
  return (
    <div className="division">
      <h4>{d.name}</h4>
      <div className="scroll-x">
        <table className="table compact standings-table">
          <thead>
            <tr>
              <th className="num sticky-1"><ColTip label="#" tip="Seed: the team's place in its conference. 1-4 are the division winners, 5-7 the wild cards; the seven of them make the playoffs." /></th>
              <th className="sticky-2">Team</th>
              <th className="num"><ColTip label="W" tip={past(season, "Regular-season wins.", "Wins this season.")} /></th>
              <th className="num"><ColTip label="L" tip={past(season, "Regular-season losses.", "Losses this season.")} /></th>
              <th className="num"><ColTip label="T" tip="Ties: rare, but a regular-season game still level after overtime ends as one." /></th>
              <th className="num wide-only"><ColTip label="Win %" tip="Winning percentage, a tie counting as half a win. 75% means 3 wins in every 4 games." /></th>
              <th className="num wide-lg"><ColTip label="PF" tip="Points for: points scored." /></th>
              <th className="num wide-lg"><ColTip label="PA" tip="Points against: points allowed." /></th>
              <th className="num wide-only"><ColTip label="Diff" tip="Point differential: points scored minus points allowed. Often a better guide to a team's strength than its record." /></th>
              <th className="num wide-lg"><ColTip label="Home" tip="Record in home games." /></th>
              <th className="num wide-lg"><ColTip label="Road" tip="Record in away games." /></th>
              <th className="num wide-lg"><ColTip label="Div" tip="Record against the other teams in its division (the first tiebreaker for a division title)." /></th>
              <th className="num wide-lg"><ColTip label="Strk" tip={<>Streak: the {season ? "closing" : "current"} run of straight wins (<b>▲</b>), losses (<b>▼</b>) or ties.</>} /></th>
              <th><ColTip label="Form" tip={`The last five ${season ? "regular-season " : ""}games, oldest on the left: W win, L loss, T tie. Point at a box for the score; click it to open that game.`} /></th>
              {season ? (
                <th><ColTip label="Playoffs" tip="How far the team went in the playoffs, or a dash for missing them." /></th>
              ) : (
                <th><ColTip label="Next" tip="The next game (vs = at home, @ = away), when it is, and this team's chance to win it according to our forecast." /></th>
              )}
            </tr>
          </thead>
          <tbody>
            {d.teams.map((t) => <StandingsRow key={t.abbr} t={t} today={today} season={season} />)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const past = (season: number | null, then: string, now: string) => (season ? then : now);

/** ▲ 3 for three straight wins, ▼ 2 for two straight losses, = 1 for a tie (spelled out for screen readers). */
function Streak({ s }: { s: string | null }) {
  const st = parseStreak(s);
  if (!st) return <span className="muted">–</span>;
  const word = st.result === "W" ? "Won" : st.result === "L" ? "Lost" : "Tied";
  const words = `${word} ${st.n} in a row`;
  return (
    <span className={`streak ${st.result === "W" ? "streak-won" : st.result === "L" ? "streak-lost" : ""}`} title={words}>
      <span className="streak-arrow" aria-hidden>{st.result === "W" ? "▲" : st.result === "L" ? "▼" : "="}</span>
      <span aria-hidden>{st.n}</span>
      <span className="visually-hidden">{words}</span>
    </span>
  );
}

function StandingsRow({ t, today, season }: { t: StandingRow; today: string; season: number | null }) {
  const seed = Number(t.seed);
  return (
    <tr className={seed > 0 && seed <= 7 ? "in-playoffs" : ""}>
      <td className="num sticky-1">{t.seed ?? ""}</td>
      <td className="nowrap sticky-2">
        <Link to={`/team/${t.abbr}`} className="team-cell">
          <TeamLogo abbr={t.abbr} />
          <span className="wide-only">{t.name}</span>
          <span className="narrow-only">{t.abbr}</span>
        </Link>
        {t.clincher && <span className="clincher muted small" title={clincherWords(t.clincher)}> {t.clincher}</span>}
      </td>
      <td className="num rec-w">{t.wins}</td>
      <td className="num rec-l">{t.losses}</td>
      <td className="num muted">{t.ties ?? "0"}</td>
      <td className="num wide-only">{winPct(t.wins, t.losses, t.ties)}</td>
      <td className="num wide-lg">{t.pf ?? ""}</td>
      <td className="num wide-lg">{t.pa ?? ""}</td>
      <td className={`num wide-only ${Number(t.diff) > 0 ? "pos-text" : Number(t.diff) < 0 ? "neg-text" : ""}`}>{minus(t.diff)}</td>
      <td className="num wide-lg"><WinLoss record={t.home} /></td>
      <td className="num wide-lg"><WinLoss record={t.road} /></td>
      <td className="num wide-lg"><WinLoss record={t.div} /></td>
      <td className="num wide-lg"><Streak s={t.streak} /></td>
      <td className="nowrap"><Form games={t.form ?? []} season={season} /></td>
      {season ? (
        <td className="nowrap"><Finish result={t.playoffs} /></td>
      ) : (
        <td className="nowrap">{t.next ? <Next g={t.next} today={today} /> : <span className="muted">–</span>}</td>
      )}
    </tr>
  );
}

/** ESPN's clinch marks: z (first-round bye), y (division), x (playoff spot), e (eliminated)... */
function clincherWords(c: string): string {
  return ({ "*": "Clinched the top seed and the bye", z: "Clinched a first-round bye", y: "Clinched the division", x: "Clinched a playoff spot", e: "Eliminated from the playoffs" } as Record<string, string>)[c] ?? c;
}

/** A past season's playoff finish; the Super Bowl winner gets a trophy. */
function Finish({ result }: { result?: string }) {
  if (!result) return <span className="muted">–</span>;
  return result === "Won Super Bowl" ? <span className="finish-champion"><span aria-hidden>🏆 </span>Won Super Bowl</span> : <span>{result}</span>;
}

function Form({ games, season }: { games: FormGame[]; season: number | null }) {
  if (!games.length) return <span className="muted">–</span>;
  return (
    <span className="form">
      {games.map((g) => {
        const verb = g.result === "W" ? "won" : g.result === "L" ? "lost" : "tied";
        const label = `${shortDate(g.date)}: ${verb} ${g.score.replace("-", "–")} ${g.home ? "vs" : "at"} ${g.opp}`;
        return (
          <Link
            key={g.id}
            to={season ? pastGameLink(g.id, season) : g.has_page ? `/game/${g.id}` : `/day/${g.date}`}
            className={`form-box form-${g.result}`}
            title={label}
            aria-label={label}
          >
            {g.result}
          </Link>
        );
      })}
    </span>
  );
}

function Next({ g, today }: { g: NextGame; today: string }) {
  const when = g.state === "in" ? "Live" : g.date === today ? tipTime(g.tip) : weekdayOrDate(g.date, today);
  return (
    <Link to={g.has_page ? `/game/${g.id}` : `/day/${g.date}`} className="next-game">
      <span className="next-opp">{g.home ? "vs" : "@"} <TeamMark abbr={g.opp} size={16} /></span>
      <span className={`next-when small ${g.state === "in" ? "live-dot" : "muted"}`}>{when}</span>
      {g.p_win !== null && <span className="next-p" title={`Chance to win: ${pct(g.p_win)}`}>{pct(g.p_win)}</span>}
    </Link>
  );
}

