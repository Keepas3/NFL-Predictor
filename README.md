# NFL Forecaster

Forecasts for every NFL game: each team's chance of winning, the predicted final score, the
spread and the total, with the reasons behind each number. A Python pipeline runs in GitHub
Actions and writes JSON; a static React site on GitHub Pages shows it. Live scores, live game
stats and news load straight from ESPN in the visitor's browser, so there is no server to keep awake.

**Live site:** https://keepas3.github.io/NFL-Predictor/

## What's on the site

- **Home.**
  - **News:** the latest NFL headlines from ESPN.
  - **Games:** by NFL week ("Week 14: Thu Dec 10 · Sun Dec 13 · Mon Dec 14"), or by day in a
    7-day or month calendar, with forecasts, live scores and results.
  - **Standings:** all eight divisions with an AFC/NFC filter, for this season or any season
    back to 2015, with playoff seeds, clinch marks and each team's next game or playoff finish.
  - News and Games fold away with the arrow beside their headings.
- **Game pages.**
  - **Forecast:** the win chance, the predicted score, spread and total (each explained), and
    the steps that build it (team ratings, home field, a backup quarterback when one is
    expected to start, then other missing starters).
  - **Starting quarterbacks:** each team's expected starter and his rating, and who he replaces
    when the usual starter is listed out.
  - **Other starters out:** the regulars the injury report rules out, each with how often he
    has started lately and what his absence costs his team.
  - **Injury report:** both teams' listed players, most serious first.
  - **Comparison:** once the forecast is locked, ESPN's FPI and the betting market for the same game.
  - **Once a game starts:** the score by quarter, top performers, the scoring summary, the win
    chance through the game, team stats side by side, and a sortable box score (passing,
    rushing, receiving, defense, kicking and more).
  - **Links out:** a Google search for the game, and YouTube highlights once it's over.
- **Team pages.** Record and ratings, the rating through the season, the schedule, the injury
  report, results, the team's player stats by category, and the roster grouped into offense,
  defense, special teams, injured reserve and practice squad (every column sorts).
- **Ratings.** Every team's net, offense and defense rating and record. Every column sorts,
  with an AFC/NFC filter.
- **Players.** Season totals for passing, rushing, receiving, defense, kicking and punting, for
  this season or any back to 2015, regular season or postseason. Filter by team, conference or
  name; every column sorts. Rates (completion %, yards per carry, passer rating...) rank only
  players with enough volume: 14 passes, 6.25 carries or 1.875 catches a team game, the NFL's
  own minimums (one field goal try or 2.5 punts for kickers and punters).
- **Player pages.** For everyone who has played this season or is on a roster: bio and injury
  status, this season's headline numbers, the game log of any season back to 2015, and
  season-by-season totals. Names in rosters and box scores open them.
- **Track record.** How the locked forecasts have done (accuracy, Brier score, log loss,
  calibration), next to ESPN FPI and the betting market on the same games. Ties count as half.
- **How it works.** The method in plain words, with the backtest results.

Column names explain themselves on hover or tap. The switcher at the top right goes to the
[NBA forecaster](https://keepas3.github.io/NBA-Predictor/) and to the
[hub page](https://keepas3.github.io/) with today's games from every sport (`web/src/sports.ts`
lists the sports).

## What goes into a forecast

1. **Team ratings.** Each team gets an offense rating (points scored above an average team)
   and a defense rating (points kept off the board), fitted by weighted ridge regression to
   every score since 2015:

   `home points = league average + half of home field + home offense − away defense`

   and the same the other way round. Recent games weigh most (a tuned 139-day half-life, so last
   season's final games count about a third by the next kickoff), and ratings are pulled
   toward average until a team has played enough to earn its number.
2. **Quarterbacks.** A team's offense is split into the team itself and whoever plays
   quarterback. Every quarterback with a game of 10 or more passes gets his own rating, fitted
   in the same regression, weighted by his share of the team's dropbacks (passes plus sacks)
   in each game, and pulled toward zero until he has played enough. A quarterback with fewer
   than 600 career dropbacks also gets a shared "inexperienced" term, fitted from the data
   (about −3 points). So when a backup starts, the offense loses the gap between the two.
   - **Who starts:** the team's quarterback from its last game, unless ESPN's injury report
     lists him out, doubtful or on a reserve list, or he has left the roster. Then it is the
     healthy rostered quarterback with the most dropbacks for the team this season (then ever).
   - The breakdown shows the change as its own step, so the team rating step still means the
     team with its usual quarterback.
3. **Other missing starters.** ESPN's game rosters say who started each game and who dressed.
   Each player has a start rate with his team that moves 15% of the way toward 1 after a game
   he starts and toward 0 after one he doesn't, so a regular sits near 1. A regular who didn't
   dress is missing: inactive, on injured reserve, or gone from the team (his rate then fades
   game by game). A side's missing value is the total start rate of its
   missing regulars on offense (line, receivers and tight ends, backs) and on defense (line,
   linebackers, defensive backs); quarterbacks, kickers and punters are left out.
   - **Cost:** fitted separately, with a long memory, on how far the ratings missed each
     score: about 0.75 points of margin per missing regular, on offense or defense.
     The team ratings are fitted on scores adjusted for it, so they mean full strength.
   - **Before a game:** the regulars ESPN's injury report lists out, doubtful or on a reserve
     list, and those no longer on the roster. Questionable counts as playing.
   - The breakdown shows it as its own step, and the game page names the missing starters.
4. **Home field.** One league-wide term fitted with the ratings, switched off at neutral sites
   (international games, the Super Bowl).
5. **Win chance.** `Phi(margin / sigma)`, with sigma (about 13 points) fitted on past games.

Not in the model yet: how good a missing player is (every regular counts the same), rest and
short weeks, travel and weather. The 2025 season is held out to judge the model honestly (`scripts/backtest.py`).

## Locks: which forecast gets graded

Forecasts keep updating until kickoff. To grade them fairly, the pipeline saves a frozen copy
(a lock) before each game. It holds the forecast, its breakdown, ESPN FPI, the betting line and
both teams' injury reports at that moment.

| Badge | Meaning |
|---|---|
| *(none)* | More than 24 hours before kickoff: nothing locked yet. |
| **Early lock** | Saved on the first run within 24 hours of kickoff. Graded only if the final lock is missed. |
| **Locked** | The final lock, 75 to 5 minutes before kickoff, after the inactives are out. This is the one that's graded. |

Nothing is ever locked after kickoff. A game whose final window was missed is graded on its
early lock, and the Track record counts those openly.

## How it runs

```
cron-job.org pinger (every 10 min, game hours) --> GitHub Actions: tick.yml (one idempotent job)
  ESPN --> new results + box scores + game rosters --> refit --> injury report --> forecasts --> locks --> site JSON
  state (CSV/JSONL) committed to the `data` branch; main never gets bot commits
  Vite build + GitHub Pages deploy, only when the site data changed
Browser: static site reads data/*.json; asks ESPN itself for live scores, live game stats and news
```

- **State** lives on the orphan `data` branch as text files: `games.csv`, `box/{season}.csv`,
  `lineups/{season}.csv` (who started), `actives/{season}.csv` (who dressed and who didn't),
  `predictions.jsonl` (append-only), `snapshots.jsonl`, `state.json` and past `standings/`.
  Commit times there prove when each forecast was made.
- **Due check.** `scripts/due_check.py` uses only the standard library and decides in seconds
  whether a ping has anything to do. A run is due when:
  - a lock is due,
  - a result is expected (about 3½ hours after kickoff), or
  - the last full run is over 3 hours old.
- **Pushes to `main`** also run the workflow, so site changes go live right away (pushes that
  change only Markdown files don't).
- **Backstop.** An hourly GitHub cron keeps things going if the pinger stops, but it often runs
  late and can miss the final-lock window.

## Local setup

Needs [uv](https://docs.astral.sh/uv/) and Node 24.

```powershell
uv sync
git worktree add state data          # the data branch, where the pipeline keeps its state
cd web; npm install; cd ..
```

Day-to-day commands:

```powershell
uv run python -m nfl_predictor.tick   # one pipeline run: sync, refit, forecasts, locks, export
npm --prefix web run dev              # the site, reading web/public/data
uv run pytest                         # Python tests
npm --prefix web test                 # site tests
```

Run the pipeline once before starting the site, so `web/public/data` has something to show.
Running it locally writes to `state/`, but nothing is pushed.

Model work:

```powershell
uv run python scripts/backfill.py                  # history from 2015 (about 40 min; cached in cache/)
uv run python scripts/backfill.py --lineups-only   # just the game rosters (about 6,500 requests)
uv run python scripts/tune.py --write              # rating decay / season carry / ridge
uv run python scripts/tune.py --qb --write         # quarterback layer on top of those
uv run python scripts/tune.py --inj --write        # injury layer on top of both
uv run python scripts/backtest.py --write-params   # sigma and the total offset, judged on 2025
```

`config/params.json` holds the tuned values and `config/backtest_summary.json` the headline
results shown on the "How it works" page. Both are committed, so changes are reviewed like code.

## Deploying

This repository deploys itself: every run of the **Tick** workflow that changes the site data
rebuilds the site and publishes it to GitHub Pages, and so does every push to `main` and every
run by hand with "force" ticked. To set it up:

1. Use a **public** GitHub repository. Runner minutes are free there, and ten-minute pings
   would use up a private repo's monthly allowance.
2. Turn on Pages first: *Settings → Pages → Build and deployment → Source: GitHub Actions*.
   (Pushing `main` starts a deploy, which fails while Pages is off.)
3. Push the `data` branch, then `main` (the run that the push to `main` starts reads `data`):
   ```powershell
   git remote add origin https://github.com/<you>/<repo>.git
   git -C state push -u origin data
   git push -u origin main
   ```
4. Into an empty repository, the first branch pushed becomes the default. Set it back:
   *Settings → General → Default branch → `main`*. GitHub runs the hourly backstop only from the
   default branch's workflows.
5. The site appears at `https://<you>.github.io/<repo>/`. To republish it any time, run the
   **Tick** workflow by hand (*Actions → Tick → Run workflow*, tick "force").

### Turning on the pinger

The final lock needs a run inside the window 75 to 5 minutes before each kickoff, which
GitHub's own cron can't promise. An outside service starts the workflow instead.

1. Create a fine-grained personal access token. Limit it to this one repository with
   **Actions: Read and write**, and nothing else.
2. On [cron-job.org](https://cron-job.org) add a job:
   - **URL:** `https://api.github.com/repos/<you>/<repo>/actions/workflows/tick.yml/dispatches`
   - **Method:** POST
   - **Body:** `{"ref":"main"}`
   - **Headers:** `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`,
     `Content-Type: application/json`
   - **Schedule:** every 10 minutes, 12:00 to 06:00 UTC. That covers every kickoff, from the
     morning international games to Monday night.
3. Most pings finish in seconds ("nothing due").

## Backtest (2025 holdout)

Rating settings tuned on 2016 to 2024, then scored once on 2025, each game predicted only from
earlier games (`reports/backtest.json` has the full output).

| | Games | Winners | Brier | Log loss | Margin error | Total error |
|---|---|---|---|---|---|---|
| This model (ratings, quarterbacks, missing starters, home field) | 285 | 63.3% | 0.2126 | 0.6143 | 9.91 | 10.73 |
| Without the injury layer | 285 | 65.4% | 0.2175 | 0.6252 | 10.06 | 10.64 |
| Without quarterbacks or injuries | 285 | 64.0% | 0.2225 | 0.6366 | 10.18 | 10.61 |
| Always pick home | 285 | 53.5% | 0.2482 | 0.6913 | | |
| Team with the better record | 285 | 65.8% | | | | |
| Betting market | 271 | 67.0% | 0.2101 | 0.6076 | 9.64 | 10.47 |
| This model, same games as the market | 271 | 64.0% | 0.2111 | 0.6108 | 9.89 | 10.69 |

- Clearly better than always picking home: log loss −0.077 (95% interval −0.118 to −0.037).
- **Quarterbacks.** The layer lowers log loss in every season from 2015 to 2026: by 0.011 in
  2025 (0.043 on the 62 games where a team's quarterback changed) and 0.006 a season on
  2016 to 2024. The backtest gives the model each game's actual starter, which is normally
  known before kickoff; live forecasts take him from the injury report until then.
- The QB settings were tuned on top of the team settings fitted without quarterbacks.
  Re-tuning everything together fitted 2016 to 2024 better (slower decay, a heavier team
  ridge) but was no better than the old model on 2025 or 2026, so the staged version is used.
  That comparison looked at 2025, so the 2025 numbers are a little less untouched than before.
- **Missing starters.** The layer lowers log loss by 0.011 in 2025 and 0.001 so far in 2026,
  and on 2016 to 2024 from 0.6286 to 0.6241 (better in every season but 2019). It picks more
  winners over 2016 to 2026 (65.3% vs 64.6%, 21 more of 2,954 games), though six fewer in 2025.
  Its settings were tuned on 2016 to 2024 with the team and quarterback settings fixed; one
  coefficient per side beat one per position group. The backtest knows each game's inactive
  list; a lock before kickoff has only the injury report, which usually agrees.
- The better-record pick won about seven more games of 285 in 2025, and more in 2024; so far in
  2026 the model is ahead. Over all eleven seasons from 2016 the model picks more winners
  (65.3% vs 61.5% of 2,954 games), mostly early in each season, when records say little.
- The market is still better, but not by much (log loss +0.003, interval −0.015 to +0.022; it
  was +0.026 before quarterbacks and +0.015 before injuries): it also knows how good each
  missing player is, the weather and late news.
- Capping blowouts helped only a little on the tuning seasons (log loss −0.0025) and would
  shrink the spreads shown, so it is not used.
- Betting lines come from each game's ESPN summary, or for most of 2023 to 2025 from ESPN's
  per-game odds feed.

## Data sources

- **ESPN's public API** (no key) supplies scores, box scores, game rosters (who started and
  who dressed), injury reports, rosters, standings, FPI, the betting line and the news feed. Team logos come from ESPN's image server.
- **Highlights and "More on Google"** are plain search links to YouTube and Google. Nothing is
  embedded, and the site sends them no data beyond the search itself.

## Honest limits

- Every missing regular counts the same, a Pro Bowl tackle or a third receiver: the model knows
  how often a player starts, not how good he is. A star's absence is undercounted and a
  part-timer's overcounted. The full injury report is shown next to the forecast for that reason.
- Questionable players count as playing. Inactives are named 90 minutes before kickoff, and a
  late scratch changes the forecast only if the injury report catches it before the lock.
- The expected starter comes from ESPN's injury report. A late decision ("questionable",
  then out) changes the forecast only when the report does, and a quarterback who has never
  played gets only the shared "inexperienced" rating.
- Seventeen games is a short season, so early-season ratings lean on last year's.
- The betting market usually beats a public model like this one. The Track record compares them
  on the same games.
- ESPN's API is undocumented and could change. Parsers are tolerant, tests run against recorded
  responses, and the site falls back to the last exported scores if live polling fails.
- This is a statistics project, not betting advice. It is not affiliated with the NFL or ESPN.
