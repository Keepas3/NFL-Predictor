import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { Forecast, GameDetail, Lock } from "../api";
import { NotFound, useGame, usePastGames, useSeasons } from "../api";
import { finalLabel } from "../components/seasons";
import { Breakdown, MissingStarters, missingOf, Starters, startersOf, TeamInjuries } from "../components/Breakdown";
import { ColTip, Failed, GameLinksOut, GradeMark, LockBadge, Loading, TeamLogo, TeamMark, useTeams, WinBar, WinLoss } from "../components/bits";
import { dateTime, longDate, num, pct, ptsClass, signed, SPREAD_TIP, spreadLabel, spreadWords, tipTime, TOTAL_TIP, totalWords } from "../format";
import { mergeLive, useLiveBox, useLiveScoreboard } from "../live";
import { BoxScore, LineScore, ScoringSummary, TeamStats, TopPerformers, WinChanceChart } from "../components/LiveStats";

export function GamePage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const season = Number(params.get("season")) || null;
  return season ? <PastGame id={id} season={season} /> : <CurrentGame id={id} />;
}

type Tab = "game" | "forecast" | "box";

/** Switches between a game's views, so the page isn't one long scroll. */
function Tabs({ tabs, value, onChange }: { tabs: { key: Tab; label: string }[]; value: Tab; onChange: (t: Tab) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={t.key === value} className={`tab ${t.key === value ? "active" : ""}`} onClick={() => onChange(t.key)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** What a started game's tab shows while ESPN's numbers load or when they won't. */
function BoxStatus({ loading }: { loading: boolean }) {
  return loading
    ? <Loading what="Loading the game stats from ESPN" />
    : <div className="empty">ESPN's game stats aren't available right now. Try again in a minute.</div>;
}

/** The logo and the team's name in a game's header: one link to the team's page. */
function HeroTeam({ abbr, name }: { abbr: string; name: string }) {
  return (
    <Link to={`/team/${abbr}`} className="hero-link">
      <TeamLogo abbr={abbr} size={72} />
      <span className="hero-name">{name}</span>
    </Link>
  );
}

/** The game so far or as it ended: who did what, the scores, how the win chance moved, the team numbers. */
function GameView({ box, forecast }: { box: NonNullable<ReturnType<typeof useLiveBox>["data"]>; forecast?: number }) {
  return (
    <>
      <div className="section"><LineScore box={box} /></div>
      <TopPerformers box={box} />
      <ScoringSummary box={box} />
      <WinChanceChart box={box} forecast={forecast} />
      <TeamStats box={box} />
    </>
  );
}

/** A finished season's game: the result from our files, the box score from ESPN. */
function PastGame({ id, season }: { id: string; season: number }) {
  const games = usePastGames(season);
  const seasons = useSeasons();
  const teams = useTeams();
  const box = useLiveBox(id, true);
  const [tab, setTab] = useState<Tab>("game");
  const label = seasons.data?.seasons.find((s) => s.season === season)?.label ?? String(season);
  if (games.isLoading) return <Loading />;
  const g = games.data?.games.find((x) => x.id === id);
  if (games.error instanceof NotFound || (games.data && !g)) {
    return <div className="empty">That game isn't in the {label} results. <Link to="/games">This week's games</Link></div>;
  }
  if (games.error || !g) return <Failed error={games.error} />;
  const team = (side: "home" | "away") => (
    <div className="hero-team">
      <HeroTeam abbr={g[side]} name={teams[g[side]]?.name ?? g[side]} />
      <div className={`hero-score ${ptsClass(g[`${side}_pts`], g[side === "home" ? "away_pts" : "home_pts"])}`}>{g[`${side}_pts`] ?? ""}</div>
    </div>
  );
  return (
    <section className="game-page">
      <div className="crumbs small">
        <Link to="/">← Back to games</Link>
      </div>
      <header className="game-hero">
        {team("away")}
        <div className="hero-mid">
          <div className="muted">{finalLabel(g.ot)} · {longDate(g.date)}</div>
          <div className="muted small">{label} season{g.week_label ? ` · ${g.week_label}` : ""}</div>
          {g.note && <div className="note">{g.note}</div>}
          <GameLinksOut away={g.away} home={g.home} date={g.date} finished />
        </div>
        {team("home")}
      </header>
      <Tabs tabs={[{ key: "game", label: "Game" }, { key: "box", label: "Box score" }]} value={tab} onChange={setTab} />
      {!box.data ? <BoxStatus loading={box.isLoading} /> : tab === "box" ? <BoxScore box={box.data} /> : <GameView box={box.data} />}
      <p className="muted small">This game is from before the site's forecasts began, so there's no forecast or grade for it.</p>
    </section>
  );
}

function CurrentGame({ id }: { id: string }) {
  const game = useGame(id);
  const g0 = game.data;
  const live = useLiveScoreboard(g0?.date ?? null, g0 ? [g0] : undefined);
  const merged = g0 ? mergeLive(g0, live.data?.get(g0.id)) : undefined;
  const box = useLiveBox(id, !!merged && merged.state !== "pre" && !merged.postponed);
  const [tab, setTab] = useState<Tab>("game");

  if (game.isLoading) return <Loading />;
  if (game.error instanceof NotFound) return <div className="empty">No such game this season. <Link to="/games">Back to this week's games</Link></div>;
  if (game.error || !merged) return <Failed error={game.error} />;
  const g: GameDetail = merged;
  const lock = g.locks.final ?? g.locks.early;
  const started = g.state !== "pre" && !g.postponed;
  // before kickoff the latest forecast; once the game is on, the locked one (the number that gets graded)
  const shown: Forecast | Lock | undefined = started ? (lock ?? g.current ?? undefined) : (g.current ?? lock);
  // a game that has started opens on what is happening; the forecast is one tab over
  const view: Tab = started ? (tab === "forecast" && !shown ? "game" : tab) : "forecast";
  const shownLabel =
    shown && shown === g.current ? (started ? "Last forecast before kickoff (not locked)" : "Current forecast")
    : lock?.basis === "final" ? "Locked forecast" : "Early locked forecast";
  const tabs: { key: Tab; label: string }[] = [{ key: "game", label: "Game" }, ...(shown ? [{ key: "forecast" as Tab, label: "Forecast" }] : []), { key: "box", label: "Box score" }];

  return (
    <section className="game-page">
      <div className="crumbs small">
        <Link to="/">← Back to games</Link>
      </div>
      <header className={`game-hero ${started ? "" : "ruled"}`}>
        <div className="hero-team">
          <HeroTeam abbr={g.away} name={g.teams.away.name} />
          {g.records && <div className="small"><WinLoss record={g.records.away} /></div>}
          {started && <div className={`hero-score ${ptsClass(g.away_pts, g.home_pts)}`}>{g.away_pts ?? ""}</div>}
        </div>
        <div className="hero-mid">
          <div className={g.state === "in" ? "live-dot" : "muted"}>
            {g.state === "pre" ? `${tipTime(g.tip)} · ${longDate(g.date)}` : g.postponed ? "Postponed" : `${g.detail ?? "Final"} · ${longDate(g.date)}`}
          </div>
          <div className="muted small">
            {g.week_label ? `${g.week_label} · ` : ""}{g.neutral ? "Neutral site: " : "at "}{g.venue ?? ""}{g.venue_city ? `, ${g.venue_city}` : ""}
          </div>
          <GameLinksOut away={g.away} home={g.home} date={g.date} finished={g.state === "post" && !g.postponed} />
          {g.note && <div className="note">{g.note}</div>}
          {g.postponed && <div className="small">Postponed. A locked forecast stays on record but is not graded.</div>}
          {shown && (
            <div className="hero-pred">
              <div className="muted small">{shownLabel}</div>
              <div className="hero-pred-score">
                <span className={ptsClass(shown.away_pts, shown.home_pts)}>{num(shown.away_pts, 0)}</span> <span className="rec-sep">-</span> <span className={ptsClass(shown.home_pts, shown.away_pts)}>{num(shown.home_pts, 0)}</span>
              </div>
              <div className="hero-lines small">
                <div className="hero-line">
                  <span className="hero-line-label"><ColTip label="Spread" tip={SPREAD_TIP} /></span>
                  <b>{spreadLabel(g.home, g.away, shown.margin)}</b>
                  <span className="muted">{spreadWords(g.home, g.away, shown.margin, (a) => (a === g.home ? g.teams.home.name : g.teams.away.name))}</span>
                </div>
                <div className="hero-line">
                  <span className="hero-line-label"><ColTip label="Total" tip={TOTAL_TIP} /></span>
                  <b>O/U {num(shown.total, 1)}</b>
                  <span className="muted">{totalWords(shown.total)}</span>
                </div>
              </div>
            </div>
          )}
          {!shown && g.state === "pre" && <div className="muted small">The forecast appears in the week of the game.</div>}
          <LockBadge lock={g.lock} />
          {g.grade && <GradeMark correct={g.grade.correct} />}
        </div>
        <div className="hero-team">
          <HeroTeam abbr={g.home} name={g.teams.home.name} />
          {g.records && <div className="small"><WinLoss record={g.records.home} /></div>}
          {started && <div className={`hero-score ${ptsClass(g.home_pts, g.away_pts)}`}>{g.home_pts ?? ""}</div>}
        </div>
      </header>

      {started && <Tabs tabs={tabs} value={view} onChange={setTab} />}

      {view === "game" && (box.data ? <GameView box={box.data} forecast={shown?.p_home} /> : <BoxStatus loading={box.isLoading} />)}

      {view === "box" && (box.data ? <BoxScore box={box.data} /> : <BoxStatus loading={box.isLoading} />)}

      {view === "forecast" && (
        <>
          {shown && (
            <>
              <div className="section">
                <h2>Win chance</h2>
                <WinBar pHome={shown.p_home} away={g.away} home={g.home} link />
              </div>
              <div className="section">
                <h2>Why this number</h2>
                <Breakdown steps={shown.steps} home={g.home} away={g.away} margin={shown.margin} />
                <Starters qbs={startersOf(shown)} home={g.home} away={g.away} />
                <MissingStarters out={missingOf(shown)} home={g.home} away={g.away} />
                {startersOf(shown) ? (
                  <p className="muted small">
                    Points of margin from each layer. Team ratings come from past games' scores, recent ones counting most, each judged
                    against the opponent's strength, with each team's quarterback of its last game. Quarterbacks: the change when the
                    injury report (or the roster) puts someone else under center. Home field is one league-wide number, zero at a neutral
                    site.{" "}
                    {missingOf(shown) || shown.steps.some((s) => s.label === "Injuries")
                      ? "Injuries: regular starters the injury report rules out, each counted by how regularly he has started."
                      : "Other injuries count only when the injury report rules out a regular starter."}
                  </p>
                ) : (
                  <p className="muted small">
                    Points of margin from each layer. Team ratings come from past games' scores, recent ones counting most, each judged
                    against the opponent's strength. Home field is one league-wide number, zero at a neutral site. This forecast is from
                    before the quarterback layer: when a starting quarterback was out, the betting line knew more than this number.
                  </p>
                )}
              </div>
            </>
          )}

          {g.state === "pre" && (
            <div className="section">
              <h2>Injury report</h2>
              <div className="two-col">
                {(["away", "home"] as const).map((s) => <TeamInjuries key={s} team={g[s]} injuries={g.injuries[s]} gameDate={g.date} />)}
              </div>
              <p className="muted small">
                ESPN's latest report, most serious first. It is saved with each lock so the model's quarterback and injury layer can later be fitted on it.
              </p>
            </div>
          )}

          {lock && <Benchmarks lock={lock} home={g.home} away={g.away} />}

          {g.current && (
            <div className="section">
              <h2>Team ratings</h2>
              <div className="scroll-x">
                <table className="table compact">
                  <thead>
                    <tr>
                      <th />
                      <th className="num"><ColTip label="Net" tip="Points of margin against an average team on a neutral field: offense plus defense." /></th>
                      <th className="num"><ColTip label="Offense" tip="Points scored per game above an average team, against average defenses." /></th>
                      <th className="num"><ColTip label="Defense" tip="Points kept off the board per game compared with an average team. Higher is better." /></th>
                      <th className="num">Record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["away", "home"] as const).map((s) => {
                      const t = g.current!.teams[s];
                      return (
                        <tr key={s}>
                          <td><TeamMark abbr={s === "home" ? g.home : g.away} link /></td>
                          <td className="num">{signed(t.net)}</td>
                          <td className="num">{signed(t.off)}</td>
                          <td className="num">{signed(t.def)}</td>
                          <td className="num"><WinLoss record={t.record} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Benchmarks({ lock, home, away }: { lock: Lock; home: string; away: string }) {
  const b = lock.benchmarks ?? ({} as Lock["benchmarks"]);
  return (
    <div className="section">
      <h2>Locked forecast and benchmarks</h2>
      <p className="muted small">
        {lock.basis === "final" ? "Final" : "Early"} lock at {dateTime(lock.locked_at)} (model {lock.model_version}).
      </p>
      <div className="scroll-x">
        <table className="table compact">
          <thead>
            <tr>
              <th />
              <th className="num"><span className="team-mark"><TeamLogo abbr={home} size={16} />{home} wins</span></th>
              <th className="num"><ColTip label="Spread" tip={SPREAD_TIP} /></th>
              <th className="num"><ColTip label="Total" tip={TOTAL_TIP} /></th>
            </tr>
          </thead>
          <tbody>
            <tr><td>This model</td><td className="num">{pct(lock.p_home)}</td><td className="num">{spreadLabel(home, away, lock.margin)}</td><td className="num">{num(lock.total)}</td></tr>
            {b.fpi_home != null && <tr><td><ColTip label="ESPN FPI" tip="ESPN's Football Power Index matchup predictor, captured at lock time." /></td><td className="num">{pct(b.fpi_home)}</td><td className="num">–</td><td className="num">–</td></tr>}
            {b.market_spread_home != null && (
              <tr>
                <td>Betting market{b.market_provider ? ` (${b.market_provider})` : ""}</td>
                <td className="num">{marketProb(b) !== null ? pct(marketProb(b)) : "–"}</td>
                <td className="num">{spreadLabel(home, away, -b.market_spread_home)}</td>
                <td className="num">{num(b.market_total)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The moneyline's home win chance with the bookmaker's margin taken out. */
function marketProb(b: Lock["benchmarks"]): number | null {
  const p = (ml: number | null) => (ml == null || ml === 0 ? null : ml > 0 ? 100 / (ml + 100) : -ml / (-ml + 100));
  const h = p(b.ml_home), a = p(b.ml_away);
  return h !== null && a !== null && h + a > 0 ? h / (h + a) : null;
}
