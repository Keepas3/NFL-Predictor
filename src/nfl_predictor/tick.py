"""One pipeline run. Identical and idempotent every time, so a skipped or dropped run loses nothing.

    uv run python -m nfl_predictor.tick

1. Every week's scoreboard of the current season (cached; only this week is re-asked
   often); box scores (and starting lineups) for newly finished games.
2. Replay all finished games through the model (a second or two).
3. Forecasts for every game in the coming LOOKAHEAD_DAYS; injury report and rosters.
4. Lock what is due (early: within 24 h; final: 75 to 5 minutes before kickoff).
5. Export the site JSON; write state.json for the next run's quick due-check.

Prints `changed=true|false` (also to $GITHUB_OUTPUT) telling the workflow whether the
site needs a new deploy.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
import time

from nfl_predictor import config, store
from nfl_predictor.export import site
from nfl_predictor.ingest import sync
from nfl_predictor.live import forecast_upcoming, load_availability
from nfl_predictor.model.engine import replay
from nfl_predictor.model.predict import ModelParams
from nfl_predictor.tracking import locks

log = logging.getLogger("tick")
LOOKAHEAD_DAYS = 8  # forecasts for the coming week (Thursday through Monday, seen from a Wednesday)
BOX_RETRY_DAYS = 7  # keep asking ESPN for a missing box score this long after the game


def run(now: dt.datetime | None = None) -> bool:
    started = time.time()
    now = now or dt.datetime.now(dt.UTC)
    today = config.today_et(now)
    params = ModelParams.load()

    games = store.load_games()
    current_season = config.season_of(today)
    try:
        weeks = sync.season_weeks(current_season, today)
    except Exception as exc:  # without the calendar, fall back to the games already on file
        log.warning("season calendar unavailable: %s", exc)
        weeks = []
    games = sync.sync_weeks(games, current_season, weeks, today)
    filled = sync.fetch_missing_boxes(games, since=today - dt.timedelta(days=BOX_RETRY_DAYS))
    store.save_games(games)
    lined = sync.fetch_missing_lineups(games, since=today - dt.timedelta(days=BOX_RETRY_DAYS)) if params.rating.inj_layer else 0
    log.info("scoreboards synced, %d new box scores, %d new lineups", filled, lined)

    seasons = sorted({int(s) for s in games["season"].dropna()})
    history: dict[str, dict[str, float]] = {}
    state, _ = replay(games, params.rating, collect=False, history=history, history_season=current_season)
    log.info("replayed through %s", state.last_day)

    horizon = (today + dt.timedelta(days=LOOKAHEAD_DAYS)).isoformat()
    upcoming = games[(games["state"] == "pre") & (games["date"] >= today.isoformat()) & (games["date"] <= horizon)]
    upcoming = upcoming[upcoming["home_id"].isin(list(config.teams())) & upcoming["away_id"].isin(list(config.teams()))]
    availability = load_availability(set(config.teams()))
    forecasts = forecast_upcoming(state, upcoming, params, availability)
    log.info("%d forecasts", len(forecasts))

    predictions = store.read_jsonl(locks.PREDICTIONS_FILE)
    due = locks.due_locks(games, predictions, now)
    if due:
        n = locks.lock(due, forecasts, now)
        log.info("locked %d forecasts: %s", n, due)
        predictions = store.read_jsonl(locks.PREDICTIONS_FILE)

    previous = store.read_state()
    past = sync.sync_past_standings(s for s in seasons if s < current_season)
    digest = site.export(games, state, forecasts, predictions, params, availability, history, now,
                         past_standings=past, weeks=weeks, season=current_season)
    changed = digest != previous.get("export_hash")
    store.write_state(_next_state(games, predictions, now, digest))
    log.info("export %s (%s) in %.0fs", digest, "changed" if changed else "unchanged", time.time() - started)
    _github_output("changed", "true" if changed else "false")
    return changed


def _next_state(games, predictions, now: dt.datetime, digest: str) -> dict:
    """What scripts/due_check.py needs: upcoming tips and their lock status, games awaiting results."""
    have = locks.locked_bases(predictions)
    horizon = now + dt.timedelta(days=3)
    upcoming = []
    awaiting = []
    for g in games.itertuples(index=False):
        if not isinstance(g.tip_utc, str):
            continue
        tip = dt.datetime.fromisoformat(g.tip_utc)
        bases = have.get(g.game_id, set())
        if g.state == "pre" and now < tip <= horizon:
            upcoming.append({"id": g.game_id, "tip": g.tip_utc, "early": bool(bases), "final": "final" in bases})
        elif g.state == "in" or (g.state == "pre" and now - dt.timedelta(days=1) < tip <= now):
            awaiting.append({"id": g.game_id, "tip": g.tip_utc})  # live, or running late
        elif g.state == "post" and g.completed and not g.has_box and tip >= now - dt.timedelta(days=3):
            awaiting.append({"id": g.game_id, "tip": g.tip_utc})  # final, box score not out yet
    return {
        "last_run": now.astimezone(dt.UTC).isoformat(timespec="seconds"),
        "export_hash": digest,
        "upcoming": sorted(upcoming, key=lambda r: r["tip"]),
        "awaiting_results": sorted(awaiting, key=lambda r: r["tip"]),
    }


def _github_output(key: str, value: str) -> None:
    line = f"{key}={value}"
    print(line)
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(line + "\n")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    run()


if __name__ == "__main__":
    main()
