import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { NotFound, useDay, useDaysIndex, usePastGames, useSeasons } from "../api";
import { Calendar, dayHref, ViewSwitch, type CalendarView } from "../components/Calendar";
import { GameCard } from "../components/GameCard";
import { Failed, Loading } from "../components/bits";
import { pastSummary, SeasonSelect, seasonOf } from "../components/seasons";
import { etDate, longDate, shortDate } from "../format";
import { mergeLive, useLiveScoreboard } from "../live";

export function DayPage() {
  const params = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const asked = search.get("view");
  const view: CalendarView = asked === "week" || asked === "month" ? asked : "days";
  const setView = (v: CalendarView) => setSearch(v === "days" ? {} : { view: v }, { replace: true });
  const href = (d: string) => dayHref(d, view);
  const index = useDaysIndex();
  const seasonsQ = useSeasons();
  const today = etDate();
  const date = params.date ?? today;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date));

  const seasons = seasonsQ.data?.seasons ?? [];
  const current = seasonsQ.data?.current ?? index.data?.season ?? null;
  const thisSeason = seasons.find((s) => s.season === current);
  // days with a file (later dates are only on the calendar)
  const days = index.data?.days.filter((d) => d.games !== null).map((d) => d.date) ?? [];
  const seasonStart = thisSeason?.first ?? days[0];
  // before this season's first game: a finished season's results (or the summer between two)
  const before = valid && !!seasonStart && date < seasonStart;
  const past = before ? seasonOf(date, seasons) : null;

  const day = useDay(valid && seasonStart && !before ? date : null);
  const live = useLiveScoreboard(valid && seasonStart && !before ? date : null, day.data?.games);
  const archive = usePastGames(past?.season ?? null);

  const bySeason = (n: number | null | undefined) => seasons.find((s) => s.season === n);
  let prev: string | undefined, next: string | undefined;
  let games;
  if (before) {
    const dates = [...new Set((archive.data?.games ?? []).map((g) => g.date))];
    if (past) {
      prev = [...dates].reverse().find((d) => d < date) ?? bySeason(past.season - 1)?.last;
      next = dates.find((d) => d > date) ?? (past.season + 1 === current ? seasonStart : bySeason(past.season + 1)?.first);
    } else {
      // the off-season: the last game before and the first one after
      prev = seasons.filter((s) => s.last < date).map((s) => s.last).sort().pop();
      next = seasons.filter((s) => s.first > date).map((s) => s.first).sort()[0];
    }
    games = (archive.data?.games ?? []).filter((g) => g.date === date).map(pastSummary);
  } else {
    prev = [...days].reverse().find((d) => d < date) ?? bySeason((current ?? 0) - 1)?.last;
    next = days.find((d) => d > date);
    games = (day.data?.games ?? []).map((g) => mergeLive(g, live.data?.get(g.id)));
    const order = { in: 0, pre: 1, post: 2 } as const;
    games.sort((a, b) => order[a.state] - order[b.state] || (a.tip ?? "").localeCompare(b.tip ?? ""));
  }
  const last = days[days.length - 1];
  // the calendar: the season on screen, each date with its number of games (null: scheduled, not yet listed)
  let count = new Map<string, number | null>();
  let span: { first: string; last: string } | undefined;
  if (before && past) {
    for (const g of archive.data?.games ?? []) count.set(g.date, (count.get(g.date) ?? 0) + 1);
    span = { first: past.first, last: past.last };
  } else if (!before && index.data?.days.length) {
    count = new Map(index.data.days.map((d) => [d.date, d.games]));
    span = { first: index.data.days[0].date, last: index.data.days[index.data.days.length - 1].date };
  }
  const oldest = seasons[seasons.length - 1]?.first ?? days[0];

  if (!valid) {
    return (
      <div className="empty">
        That isn't a date. <Link to="/games">Back to today</Link>
      </div>
    );
  }
  const loading = (seasonsQ.isLoading && index.isLoading) || (before ? archive.isLoading : day.isLoading);
  const empty = before ? !loading && (!past || games.length === 0) : day.error instanceof NotFound || (!!day.data && games.length === 0);

  return (
    <section>
      <div className="day-nav">
        {prev ? <Link to={href(prev)} className="btn">← {shortDate(prev)}</Link> : <span />}
        <div className="day-title">
          <h1>{date === today ? "Today" : longDate(date)}</h1>
          {date === today && <div className="muted small">{longDate(date)}</div>}
          {before && past && <div className="muted small">{past.label} season</div>}
        </div>
        {next ? <Link to={href(next)} className="btn">{shortDate(next)} →</Link> : <span />}
      </div>
      <div className="day-tools">
        <SeasonSelect
          value={past?.season ?? (before ? null : current)}
          seasons={seasons}
          current={current}
          label="Jump to a season"
          onChange={(s) => navigate(s === current && view === "days" ? "/games" : href(s === current ? today : bySeason(s)?.first ?? today))}
        />
        <label className="muted small">
          Jump to{" "}
          <input
            type="date"
            value={date}
            min={oldest}
            max={last}
            onChange={(e) => e.target.value && navigate(href(e.target.value))}
          />
        </label>
        {date !== today && <Link to={href(today)} className="small">Back to today</Link>}
        <ViewSwitch view={view} onChange={setView} single />
        {!before && live.isError && <span className="muted small">Live scores unavailable; showing the last update.</span>}
      </div>
      {view !== "days" && span && (
        <Calendar
          key={view}
          view={view}
          count={count}
          first={span.first}
          last={span.last}
          today={today}
          selected={date}
          onPick={(d) => navigate(href(d))}
        />
      )}
      {loading && <Loading what="Loading games" />}
      {!before && day.error && !(day.error instanceof NotFound) && <Failed error={day.error} />}
      {before && archive.error && <Failed error={archive.error} />}
      {empty && (
        <div className="empty">
          {!before && last && date > last ? (
            <>
              The schedule on file runs to {shortDate(last)} for now; playoff games are added once the matchups are set.{" "}
              <Link to={href(last)}>Latest day: {shortDate(last)}</Link>
            </>
          ) : before && !past ? (
            <>
              {oldest && date < oldest ? (
                <>Results on this site go back to the 2015 season.{" "}</>
              ) : (
                <>No NFL games on {longDate(date)}: it's the off-season.{" "}</>
              )}
              {next && <Link to={href(next)}>{oldest && date < oldest ? "First games on file" : "Next games"}: {shortDate(next)}</Link>}
            </>
          ) : (
            <>
              No NFL games on {longDate(date)}.{" "}
              {next && <Link to={href(next)}>Next games: {shortDate(next)}</Link>}
            </>
          )}
        </div>
      )}
      <div className="grid">
        {games.map((g) => (
          <GameCard key={g.id} g={g} season={past?.season} dated />
        ))}
      </div>
      {before && games.length > 0 && (
        <p className="muted small footnote">
          Results from the {past?.label} season, before this site's forecasts began. Open a game for its box score.
        </p>
      )}
      {games.some((g) => g.forecast) && (
        <p className="muted small footnote">
          Win chance, predicted score, spread and total. Upcoming games update with every injury report
          until the forecast is locked 75 to 5 minutes before kickoff; the locked number is the one that gets graded.
        </p>
      )}
    </section>
  );
}
