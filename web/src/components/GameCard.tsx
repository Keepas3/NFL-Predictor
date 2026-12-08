import { Link } from "react-router";
import type { GameSummary } from "../api";
import { dayLabel, etDate, num, ptsClass, spreadLabel, spreadWords, tipTime, totalWords } from "../format";
import { GradeMark, HighlightsLink, LockBadge, TeamLogo, TeamName, useTeams, WinBar } from "./bits";

/** The tile opens the game; its team names and logos open the teams' pages. `season`: a finished season's game, whose page is the box score. `dated`: the header names the day as well
 * as the kickoff time ("Thu, Dec 10 · 8:15 PM · Final"), for lists that span several days. */
export function GameCard({ g, season, dated = false }: { g: GameSummary; season?: number; dated?: boolean }) {
  const f = g.forecast;
  const teams = useTeams();
  const name = (abbr: string) => teams[abbr]?.short ?? abbr;
  const started = g.state !== "pre" && !g.postponed;
  const status = g.state === "pre" ? tipTime(g.tip) : g.detail ?? (g.state === "post" ? "Final" : "Live");
  // a live game's clock says all there is to say; a finished game without a kickoff time on file skips it
  const time = g.tip ? tipTime(g.tip) : g.state === "pre" ? "TBD" : null;
  const when = dated && g.state !== "in"
    ? [dayLabel(g.date, etDate()), time, g.state === "post" ? status : null].filter(Boolean).join(" · ")
    : status;
  const href = season ? `/game/${g.id}?season=${season}` : `/game/${g.id}`;
  return (
    <article className={`game-card state-${g.state}`}>
      {g.has_page && <Link to={href} className="card-link" aria-label={`${g.away} at ${g.home}, ${season ? "box score" : "details"}`} />}
      <header className="game-card-head">
        <span className={g.state === "in" ? "live-dot" : "muted"}>{when}</span>
        <span className="head-right">
          {g.note ? <span className="note">{g.note}</span> : g.neutral ? <span className="note">Neutral site</span> : null}
          {g.state === "post" && !g.postponed && <HighlightsLink away={g.away} home={g.home} date={g.date} compact className="card-team-link" />}
          <LockBadge lock={g.lock} />
        </span>
      </header>
      <div className="matchup">
        {started && f && (
          <div className="team-row col-labels muted" aria-hidden>
            <span /><span /><span className="pred">Forecast</span><span className="score">Score</span>
          </div>
        )}
        {(["away", "home"] as const).map((side) => {
          const abbr = side === "home" ? g.home : g.away;
          const pts = side === "home" ? g.home_pts : g.away_pts;
          const other = side === "home" ? g.away_pts : g.home_pts;
          const pred = f ? (side === "home" ? f.home_pts : f.away_pts) : null;
          const otherPred = f ? (side === "home" ? f.away_pts : f.home_pts) : null;
          const winning = started && pts !== null && other !== null && pts > other;
          return (
            <div className={`team-row ${winning ? "leading" : ""}`} key={side}>
              <Link to={`/team/${abbr}`} className="card-team-link" tabIndex={-1} aria-hidden><TeamLogo abbr={abbr} size={28} /></Link>
              <span className="team-name">
                <Link to={`/team/${abbr}`} className="card-team-link"><TeamName abbr={abbr} /></Link>
                {side === "home" && !g.neutral && <span className="muted small"> home</span>}
              </span>
              <span className={`pred ${ptsClass(pred, otherPred)}`} title="Predicted points">{pred !== null ? num(pred, 0) : ""}</span>
              <span className={`score ${started ? ptsClass(pts, other) : ""}`}>{started && pts !== null ? pts : ""}</span>
            </div>
          );
        })}
      </div>
      {f ? (
        <>
          <WinBar pHome={f.p_home} away={g.away} home={g.home} />
          <footer className="game-card-foot">
            <span title={`Spread: ${spreadWords(g.home, g.away, f.margin, name)}`}><span className="foot-label">Spread </span>{spreadLabel(g.home, g.away, f.margin)}</span>
            <span title={`Total (over/under): ${totalWords(f.total)}`}><span className="foot-label">Total </span>O/U {num(f.total, 1)}</span>
            {g.grade && <GradeMark correct={g.grade.correct} />}
          </footer>
        </>
      ) : (
        <footer className="game-card-foot muted small">
          {season
            ? "Before this site's forecasts · open for the box score"
            : g.postponed ? "Postponed: no result, nothing to grade."
            : g.state === "post" ? "Before this site's forecasts · open for the box score"
            : "Forecast appears in the week of the game"}
        </footer>
      )}
    </article>
  );
}
