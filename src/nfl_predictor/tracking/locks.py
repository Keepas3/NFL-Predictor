"""Lock forecasts before kickoff; the Track Record grades only locked forecasts.

Two locks per game (rules carried over from soccer-predictor's prediction/tracking.py:
never after the start, idempotent, append-only):
- early: the first tick within EARLY_LOCK_HOURS of kickoff.
- final: a tick within [kickoff - FINAL_WINDOW_START_MIN, kickoff - FINAL_WINDOW_END_MIN].
  NFL teams name their inactive players 90 minutes before kickoff, so the window
  opens just after that. If no tick lands in it, the early lock stands and the game
  counts as a missed final lock.
Both windows are first guesses.

At each lock we also snapshot ESPN FPI, the sportsbook line and every injury status:
they can't be recovered later, and they are the benchmarks and the data to refit the
status -> play-probability guesses.
"""

from __future__ import annotations

import datetime as dt
import logging

import pandas as pd

from nfl_predictor import store
from nfl_predictor.ingest import espn, parse

log = logging.getLogger(__name__)

EARLY_LOCK_HOURS = 24
FINAL_WINDOW_START_MIN = 75
FINAL_WINDOW_END_MIN = 5
PREDICTIONS_FILE = "predictions.jsonl"
SNAPSHOTS_FILE = "snapshots.jsonl"


def _tip(value) -> dt.datetime | None:
    if not isinstance(value, str) or not value:
        return None
    return dt.datetime.fromisoformat(value)


def locked_bases(predictions: list[dict]) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for p in predictions:
        out.setdefault(p["game_id"], set()).add(p["basis"])
    return out


def due_locks(games: pd.DataFrame, predictions: list[dict], now: dt.datetime) -> list[tuple[str, str]]:
    """(game_id, basis) pairs to lock now. Only games ESPN still shows as not started."""
    locked = locked_bases(predictions)
    due = []
    for g in games[games["state"] == "pre"].itertuples(index=False):
        tip = _tip(g.tip_utc)
        if tip is None or now >= tip:
            continue
        have = locked.get(g.game_id, set())
        minutes_left = (tip - now).total_seconds() / 60
        if FINAL_WINDOW_END_MIN <= minutes_left <= FINAL_WINDOW_START_MIN and "final" not in have:
            due.append((g.game_id, "final"))
        elif minutes_left <= EARLY_LOCK_HOURS * 60 and not have:
            due.append((g.game_id, "early"))
    return due


def lock(due: list[tuple[str, str]], forecasts: dict[str, dict], now: dt.datetime) -> int:
    """Append locked records (and benchmark snapshots) for the due games we have forecasts for."""
    records, snapshots = [], []
    stamp = now.astimezone(dt.UTC).isoformat(timespec="seconds")
    for game_id, basis in due:
        f = forecasts.get(game_id)
        if f is None:
            log.warning("no forecast for due game %s", game_id)
            continue
        pregame, game_injuries = {}, []
        try:
            summary = espn.summary(game_id, ttl_seconds=0 if basis == "final" else 300)
            state = (((summary.get("header") or {}).get("competitions") or [{}])[0].get("status") or {}).get("type", {}).get("state")
            if state and state != "pre":
                log.info("game %s already started per ESPN; not locking", game_id)
                continue
            pregame = parse.parse_pregame(summary)
            game_injuries = parse.parse_game_injuries(summary)
        except Exception as exc:  # benchmarks are nice to have; the lock itself must happen
            log.warning("summary for %s failed: %s", game_id, exc)
        records.append(
            {
                "game_id": game_id,
                "basis": basis,
                "locked_at": stamp,
                "tip_utc": f["tip_utc"],
                "date": f["date"],
                "season": f["season"],
                "home_id": f["home_id"],
                "away_id": f["away_id"],
                "p_home": f["p_home"],
                "home_pts": f["home_pts"],
                "away_pts": f["away_pts"],
                "margin": f["margin"],
                "total": f["total"],
                "steps": f["steps"],
                "players": {side: f["teams"][side]["players"][:16] for side in ("home", "away")},
                "benchmarks": pregame,
                "model_version": f["model_version"],
            }
        )
        snapshots.append({"game_id": game_id, "basis": basis, "taken_at": stamp, "pregame": pregame, "injuries": game_injuries})
    store.append_jsonl(SNAPSHOTS_FILE, snapshots)
    return store.append_jsonl(PREDICTIONS_FILE, records)
