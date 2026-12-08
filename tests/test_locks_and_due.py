import datetime as dt
import importlib.util
from pathlib import Path

import pandas as pd

from nfl_predictor import store
from nfl_predictor.tracking import locks

UTC = dt.UTC


def _load_due_check():
    path = Path(__file__).resolve().parents[1] / "scripts" / "due_check.py"
    spec = importlib.util.spec_from_file_location("due_check", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _games(tip: dt.datetime, state="pre") -> pd.DataFrame:
    return pd.DataFrame([{"game_id": "1", "state": state, "tip_utc": tip.isoformat()}])


def test_due_locks_windows():
    tip = dt.datetime(2026, 12, 4, 0, 30, tzinfo=UTC)
    games = _games(tip)
    assert locks.due_locks(games, [], tip - dt.timedelta(hours=30)) == []
    assert locks.due_locks(games, [], tip - dt.timedelta(hours=10)) == [("1", "early")]
    assert locks.due_locks(games, [{"game_id": "1", "basis": "early"}], tip - dt.timedelta(hours=10)) == []
    assert locks.due_locks(games, [{"game_id": "1", "basis": "early"}], tip - dt.timedelta(minutes=30)) == [("1", "final")]
    # the final window opens 75 minutes before kickoff, after inactives are named (about T-90)
    assert locks.due_locks(games, [{"game_id": "1", "basis": "early"}], tip - dt.timedelta(minutes=74)) == [("1", "final")]
    assert locks.due_locks(games, [{"game_id": "1", "basis": "early"}], tip - dt.timedelta(minutes=80)) == []
    # missed the early lock entirely: inside the final window it goes straight to final
    assert locks.due_locks(games, [], tip - dt.timedelta(minutes=20)) == [("1", "final")]
    # the last minutes before tip: early lock only if nothing is locked; never a final
    assert locks.due_locks(games, [], tip - dt.timedelta(minutes=3)) == [("1", "early")]
    assert locks.due_locks(games, [{"game_id": "1", "basis": "final"}], tip - dt.timedelta(minutes=20)) == []


def test_never_locks_after_tip_or_once_started():
    tip = dt.datetime(2026, 12, 4, 0, 30, tzinfo=UTC)
    assert locks.due_locks(_games(tip), [], tip) == []
    assert locks.due_locks(_games(tip), [], tip + dt.timedelta(minutes=1)) == []
    assert locks.due_locks(_games(tip, state="in"), [], tip - dt.timedelta(minutes=20)) == []


def test_lock_appends_and_skips_started_games(monkeypatch):
    from nfl_predictor.ingest import espn

    tip = dt.datetime(2026, 12, 4, 0, 30, tzinfo=UTC)
    summaries = {
        "1": {"header": {"competitions": [{"status": {"type": {"state": "pre"}}, "competitors": [{"id": "14", "homeAway": "home"}]}]},
              "predictor": {"homeTeam": {"id": "14", "gameProjection": "60"}}, "pickcenter": []},
        "2": {"header": {"competitions": [{"status": {"type": {"state": "in"}}}]}},
    }
    monkeypatch.setattr(espn, "summary", lambda gid, ttl_seconds=0: summaries[gid])
    forecast = {"tip_utc": tip.isoformat(), "date": "2026-12-03", "season": 2026, "home_id": "14", "away_id": "27",
                "p_home": 0.7, "home_pts": 24, "away_pts": 20, "margin": 4, "total": 44, "steps": [],
                "teams": {"home": {"players": []}, "away": {"players": []}}, "model_version": "t"}
    n = locks.lock([("1", "final"), ("2", "final")], {"1": forecast, "2": forecast}, tip - dt.timedelta(minutes=20))
    assert n == 1
    saved = store.read_jsonl(locks.PREDICTIONS_FILE)
    assert [(p["game_id"], p["basis"]) for p in saved] == [("1", "final")]
    assert saved[0]["benchmarks"]["fpi_home"] == 0.6
    assert len(store.read_jsonl(locks.SNAPSHOTS_FILE)) == 1


def test_due_check_rules():
    due_check = _load_due_check()
    assert due_check.FINAL_CHECK_MINUTES >= locks.FINAL_WINDOW_START_MIN
    now = dt.datetime(2026, 12, 3, 20, 0, tzinfo=UTC)
    fresh = {"last_run": (now - dt.timedelta(minutes=30)).isoformat()}
    assert due_check.is_due(None, now)[0]
    assert due_check.is_due({"last_run": (now - dt.timedelta(hours=5)).isoformat()}, now)[0]
    assert not due_check.is_due(fresh, now)[0]
    far = {"id": "1", "tip": (now + dt.timedelta(hours=30)).isoformat(), "early": False, "final": False}
    assert not due_check.is_due(fresh | {"upcoming": [far]}, now)[0]
    soon = far | {"tip": (now + dt.timedelta(hours=5)).isoformat()}
    assert due_check.is_due(fresh | {"upcoming": [soon]}, now)[0]
    soon_locked = soon | {"early": True}
    assert not due_check.is_due(fresh | {"upcoming": [soon_locked]}, now)[0]
    window = soon_locked | {"tip": (now + dt.timedelta(minutes=35)).isoformat()}
    assert due_check.is_due(fresh | {"upcoming": [window]}, now)[0]
    playing = {"id": "2", "tip": (now - dt.timedelta(minutes=60)).isoformat()}
    assert not due_check.is_due(fresh | {"awaiting_results": [playing]}, now)[0]
    # an NFL game runs about 3 h 10 min: no point asking for the result before then
    running_long = playing | {"tip": (now - dt.timedelta(minutes=180)).isoformat()}
    assert not due_check.is_due(fresh | {"awaiting_results": [running_long]}, now)[0]
    finished = playing | {"tip": (now - dt.timedelta(minutes=215)).isoformat()}
    assert due_check.is_due(fresh | {"awaiting_results": [finished]}, now)[0]
    # an early lock that already happened: the final window still makes a tick due
    final_window = soon_locked | {"tip": (now + dt.timedelta(minutes=78)).isoformat()}
    assert due_check.is_due(fresh | {"upcoming": [final_window]}, now)[0]
