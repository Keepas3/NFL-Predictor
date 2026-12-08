import { useMeta } from "../api";
import { TeamMark } from "../components/bits";
import { PlayerName } from "../components/players";
import { num, pct, signed } from "../format";

const INJ_ROWS: [string, string, "off" | "def"][] = [
  ["OL", "Offensive line", "off"], ["REC", "Wide receivers and tight ends", "off"], ["RB", "Running backs", "off"],
  ["DL", "Defensive line", "def"], ["LB", "Linebackers", "def"], ["DB", "Cornerbacks and safeties", "def"],
];

const INJ_POOLED_ROWS: [string, string, "off" | "def"][] = [
  ["OL", "On offense (line, receivers, backs)", "off"], ["DL", "On defense", "def"],
];

const VARIANT_NAMES: Record<string, string> = {
  model: "This model",
  model_without_injuries: "Without the injury layer",
  model_without_qbs: "Without quarterbacks or injuries",
  always_home: "Always pick the home team",
  market: "Betting market (line near kickoff)",
  model_on_market_games: "This model, same games as the market",
};

export function MethodologyPage() {
  const meta = useMeta();
  const bt = meta.data?.backtest;
  const lw = meta.data?.lock_windows;
  const qb = meta.data?.quarterbacks ?? null;
  const inj = meta.data?.injuries ?? null;
  let n = 1;
  return (
    <section className="prose">
      <h1>How the forecasts work</h1>
      <p>
        Every game gets a win probability for each team, a predicted final score, the spread (predicted margin) and the total.
        The forecast is built in layers, and the game page shows how much each one moved the number.
      </p>

      <h2>{n++}. Team ratings: points scored and allowed</h2>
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

      {qb && (
        <>
          <h2>{n++}. Quarterbacks</h2>
          <p>
            Every quarterback has a rating of his own, fitted together with the team ratings: a team's points come from its offense, its
            quarterbacks (in proportion to the dropbacks each took) and the opponent's defense.
          </p>
          <p className="formula">home points = league average + half of home field + home offense + home quarterback − away defense</p>
          <p>
            Teams that changed quarterbacks are what tell a quarterback apart from the rest of his offense. When a team has had the same one for
            years the scores alone can't split them, so both are pulled toward average and the strength of those pulls, tuned on past seasons,
            decides the split. A quarterback with fewer than {num(qb.new_drops, 0)} career dropbacks also carries a fitted penalty, now{" "}
            {signed(qb.new_qb)} points a game: that is how a backup's first starts are rated.
          </p>
          <p>
            Before a game the expected starter is the team's quarterback of its last game, unless ESPN's injury report lists him Out, Doubtful,
            on injured reserve or suspended, or he has left the roster. Then it is the healthy quarterback on the roster who has thrown the most
            for the team. The game page names both starters, and the forecast shows the change as its own step.
          </p>
          {qb.starters.length > 0 && (
            <details className="qb-table">
              <summary>Each team's quarterback of its last game, by rating</summary>
              <table className="table compact">
                <thead>
                  <tr><th>Team</th><th>Quarterback</th><th className="num">Rating</th></tr>
                </thead>
                <tbody>
                  {qb.starters.map((r) => (
                    <tr key={r.team}>
                      <td><TeamMark abbr={r.team} size={18} link /></td>
                      <td><PlayerName id={r.id} name={r.name} />{r.new && <span className="muted small"> · inexperienced</span>}</td>
                      <td className="num">{signed(r.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small">Points per game his offense scores with him, against an average quarterback.</p>
            </details>
          )}
        </>
      )}

      {inj && (
        <>
          <h2>{n++}. Other injuries: missing starters</h2>
          <p>
            ESPN lists who started every game. For each team the model keeps a start rate for every player: after each game it moves{" "}
            {pct(inj.alpha)} of the way toward 1 if he started and toward 0 if he didn't, so a regular sits near 1 and a part-timer lower.
            A regular missed a game if he didn't dress: on the inactive list teams name 90 minutes before kickoff, on a reserve list such as
            injured reserve, or gone from the team. Not starting alone doesn't count, since which receivers, backs and defensive backs start
            depends on the first play's formation. A team's missing value is the total start rate of the regulars who sat out; a player who
            is gone for good fades out as his start rate falls game by game.
          </p>
          <p>
            What a missing starter costs is fitted on how far the ratings missed each score, over every season since 2015
            {inj.pooled ? ": one number for the offense and one for the defense" : ", for each position group"}. One season says little about
            it, so unlike the team ratings this fit keeps a long memory. The team ratings are fitted with the scores adjusted for it, so they
            describe each team at full strength.
          </p>
          <div className="section scroll-x">
            <table className="table compact" style={{ maxWidth: "30rem" }}>
              <thead>
                <tr><th>A regular starter missing</th><th className="num">Points of his team's margin</th></tr>
              </thead>
              <tbody>
                {(inj.pooled ? INJ_POOLED_ROWS : INJ_ROWS).filter(([g]) => g in inj.coefs).map(([g, label, side]) => (
                  <tr key={g}>
                    <td>{label}</td>
                    <td className="num">{signed(side === "off" ? inj.coefs[g] : -inj.coefs[g])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            An offensive starter's absence lowers his team's score; a defensive starter's raises the opponent's. A part-time starter counts
            in proportion to his start rate.
          </p>
          <p>
            Before a game, regulars the injury report lists Out, Doubtful, on injured reserve or suspended, and regulars no longer on the
            roster, count as missing; Questionable players count as playing. The game page lists them and what each costs. In the backtest
            the model is given each game's inactive list, which a forecast locked before kickoff often has too; earlier in the week the
            injury report gets it right most of the time but not always.
          </p>
        </>
      )}

      <h2>{n++}. Home field</h2>
      <p>
        One league-wide number, fitted with the ratings: about {meta.data ? num(meta.data.home_field) : "–"} points of margin at the moment. It is
        switched off at neutral sites, such as games in London, Munich or São Paulo and the Super Bowl.
      </p>

      <h2>{n++}. From margin to win chance</h2>
      <p>
        The ratings give both scores, so they give the margin and the total. The win chance treats the real margin as the predicted margin plus
        noise of about {num(meta.data?.sigma ?? null)} points, a spread measured from past games. Football margins bunch at 3 and 7 points, so
        a spread of 2.5 and one of 3.5 mean more different things than they look. The smooth curve used here doesn't model that bunching;
        its width is fitted so that, over past seasons, favourites of each size won about as often as their chances said.
      </p>

      <h2>What isn't in the model yet</h2>
      <ul>
        {inj ? (
          <li>
            <b>Star power.</b> {inj.pooled ? "On each side of the ball" : "Within a position group"} every regular counts the same: a missing
            All-Pro tackle costs what a missing average one does, and a Questionable player counts as playing. The market tells these apart, so it still knows more when a star is out.
          </li>
        ) : qb ? (
          <li>
            <b>Other injuries.</b> Only the quarterback is in the number. A missing star receiver, left tackle or pass rusher is not, so the market
            knows more than this site when one is out. The injury report is saved at every lock so such a layer could be fitted on real data.
          </li>
        ) : (
          <li>
            <b>Quarterbacks and injuries.</b> A starting quarterback missing a game moves a betting line by several points; this model does not
            see it yet. Until it does, trust the market over this site whenever a starter is out. The injury report is saved at every lock so that
            layer can be fitted and tested on real data.
          </li>
        )}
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
