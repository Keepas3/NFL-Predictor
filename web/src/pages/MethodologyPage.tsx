import { useMeta } from "../api";
import { num, pct } from "../format";

const VARIANT_NAMES: Record<string, string> = {
  model: "This model (ratings + home field)",
  always_home: "Always pick the home team",
  market: "Betting market (line near kickoff)",
  model_on_market_games: "This model, same games as the market",
};

export function MethodologyPage() {
  const meta = useMeta();
  const bt = meta.data?.backtest;
  const lw = meta.data?.lock_windows;
  return (
    <section className="prose">
      <h1>How the forecasts work</h1>
      <p>
        Every game gets a win probability for each team, a predicted final score, the spread (predicted margin) and the total.
        The forecast is built in layers, and the game page shows how much each one moved the number.
      </p>

      <h2>1. Team ratings: points scored and allowed</h2>
      <p>
        Each team gets an offense rating (points it scores per game more than an average team would, against an average defense) and a
        defense rating (points it keeps off the board). They are fitted to every score since 2015, so a predicted score is
      </p>
      <p className="formula">home points = league average + half of home field + home offense − away defense</p>
      <p>
        and the same the other way round. Strength of schedule is built in, because every result is judged against the opponent's ratings.
        Recent games count most: a game's weight halves every {meta.data?.half_life_days ?? "–"} days
        {meta.data && meta.data.season_carry < 1 ? (
          <>, and when a new season starts older games keep {pct(meta.data.season_carry)} of their weight</>
        ) : (
          <>
            , so over the off-season (about seven months) even last season's final games drop to
            about {meta.data?.half_life_days ? pct(Math.pow(0.5, 215 / meta.data.half_life_days)) : "–"} of their weight
          </>
        )}
        . Ratings are pulled toward average until a team has played enough
        to earn its number, which matters with only 17 games a season: early on, last season's ratings still carry a lot.
      </p>

      <h2>2. Home field</h2>
      <p>
        One league-wide number, fitted with the ratings: about {meta.data ? num(meta.data.home_field) : "–"} points of margin at the moment. It is
        switched off at neutral sites, such as games in London, Munich or São Paulo and the Super Bowl.
      </p>

      <h2>3. From margin to win chance</h2>
      <p>
        The ratings give both scores, so they give the margin and the total. The win chance treats the real margin as the predicted margin plus
        noise of about {num(meta.data?.sigma ?? null)} points, a spread measured from past games. Football margins bunch at 3 and 7 points, so
        a spread of 2.5 and one of 3.5 mean more different things than they look. The smooth curve used here doesn't model that bunching;
        its width is fitted so that, over past seasons, favourites of each size won about as often as their chances said.
      </p>

      <h2>What isn't in the model yet</h2>
      <ul>
        <li>
          <b>Quarterbacks and injuries.</b> A starting quarterback missing a game moves a betting line by several points; this model does not
          see it yet. Until it does, trust the market over this site whenever a starter is out. The injury report is saved at every lock so that
          layer can be fitted and tested on real data.
        </li>
        <li><b>Rest, travel and weather.</b> Byes, short weeks after Thursday games, long trips and wind will each be added only if they help on past seasons.</li>
      </ul>

      <h2>Locks</h2>
      <p>
        A forecast is locked twice: once within {lw?.early_hours ?? 24} hours of kickoff, and again {lw ? `${lw.final_start_min} to ${lw.final_end_min}` : "75 to 5"}{" "}
        minutes before kickoff, after teams name their inactive players (about 90 minutes before). The final lock is the one that gets graded;
        if no run lands in that window, the early lock stands. A tie counts as half right.
      </p>

      <h2>How good is it?</h2>
      {bt ? (
        <>
          <p>
            The settings were fitted on the {bt.tune_seasons[0]} to {bt.tune_seasons[bt.tune_seasons.length - 1]} seasons and then tested once on
            {" "}{bt.holdout_season} ({bt.games} games). The model never saw that season while it was being built, and each game was predicted only
            from games played before it.
          </p>
          <div className="section scroll-x">
            <table className="table compact">
              <thead>
                <tr>
                  <th />
                  <th className="num">Games</th>
                  <th className="num">Winners</th>
                  <th className="num">Brier</th>
                  <th className="num">Log loss</th>
                  <th className="num wide-only">Margin err.</th>
                  <th className="num wide-only">Total err.</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(bt.variants).map(([k, v]) => (
                  <tr key={k}>
                    <td className="label-col">{VARIANT_NAMES[k] ?? k}</td>
                    <td className="num">{v.n ?? ""}</td>
                    <td className="num">{pct(v.accuracy ?? null, 1)}</td>
                    <td className="num">{num(v.brier ?? null, 4)}</td>
                    <td className="num">{num(v.log_loss ?? null, 4)}</td>
                    <td className="num wide-only">{num(v.margin_mae ?? null, 2)}</td>
                    <td className="num wide-only">{num(v.total_mae ?? null, 2)}</td>
                  </tr>
                ))}
                {bt.better_record_accuracy != null && (
                  <tr><td>Team with the better record</td><td /><td className="num">{pct(bt.better_record_accuracy, 1)}</td><td /><td /><td className="wide-only" /><td className="wide-only" /></tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Brier score and log loss grade the probabilities (lower is better); winners counts a tie as half. {bt.caveat}
          </p>
        </>
      ) : (
        <p className="muted">Backtest results appear here once published.</p>
      )}

      <h2>Data and honesty</h2>
      <ul>
        <li>Scores, box scores, injuries, standings and benchmarks come from ESPN's public site data. Live scores load straight from ESPN in your browser.</li>
        <li>Forecasts are locked before kickoff and committed to a public repository, so lock times can be checked. The Track Record page grades only locked forecasts, never ones recomputed after the fact.</li>
        <li>This is a statistics project, not betting advice. It is not affiliated with the NFL, its teams or ESPN; team names are used only to identify the games.</li>
      </ul>
      {meta.data && <p className="muted small">Model version {meta.data.model_version}. Data updated {new Date(meta.data.generated_at).toLocaleString()}.</p>}
    </section>
  );
}
