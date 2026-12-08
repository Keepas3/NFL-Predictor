"""End to end on a small synthetic league: replay -> forecasts -> locks -> export, no network."""

import datetime as dt
import json

import numpy as np
import pandas as pd

from nfl_predictor import config, store
from nfl_predictor.export import site
from nfl_predictor.ingest import espn
from nfl_predictor.live import Availability, forecast_upcoming, name_key
from nfl_predictor.model.engine import replay
from nfl_predictor.model.predict import ModelParams
from nfl_predictor.store import GAME_COLUMNS

TEAMS = sorted(config.teams())[:8]
SEASON = 2026


def _game(gid, day, week, h, a, hp=None, ap=None, state="post", neutral=False):
    row = {c: None for c in GAME_COLUMNS}
    row.update(game_id=gid, season=SEASON, season_type=2, week=week, date=day.isoformat(),
               tip_utc=f"{day.isoformat()}T18:00:00+00:00", state=state, completed=state == "post",
               home_id=h, away_id=a, home_pts=hp, away_pts=ap, periods=4 if state == "post" else None,
               neutral=neutral, has_box=state == "post")
    return row


def _league(rng, weeks=10):
    """Eight teams, four Sunday games a week; then next Sunday's games, not started."""
    rows = []
    first = dt.date(2026, 9, 13)
    for w in range(weeks):
        day = first + dt.timedelta(weeks=w)
        order = rng.permutation(TEAMS)
        for k in range(4):
            h, a = order[2 * k], order[2 * k + 1]
            hp, ap = int(rng.normal(24, 9)), int(rng.normal(21, 9))
            rows.append(_game(f"g{w}-{k}", day, w + 1, h, a, max(hp, 0), max(ap, 0)))
    rows[0].update(home_pts=20, away_pts=20)  # a tie
    day = first + dt.timedelta(weeks=weeks)
    rows.append(_game("up0", day, weeks + 1, TEAMS[0], TEAMS[1], state="pre"))
    rows.append(_game("up1", day, weeks + 1, TEAMS[2], TEAMS[3], state="pre", neutral=True))  # London
    weeks_cal = [{"season_type": 2, "week": w + 1, "label": f"Week {w + 1}",
                  "start": (first + dt.timedelta(weeks=w, days=-3)).isoformat(),
                  "end": (first + dt.timedelta(weeks=w, days=3)).isoformat()} for w in range(weeks + 1)]
    return pd.DataFrame(rows)[GAME_COLUMNS], weeks_cal, day


def _standings_feed(abbr):
    return {"children": [{"name": "American Football Conference", "abbreviation": "AFC", "children": [
        {"name": "AFC East", "standings": {"entries": [
            {"team": {"abbreviation": abbr, "displayName": "Home Team"},
             "stats": [{"name": "playoffSeed", "displayValue": "1"}, {"name": "wins", "displayValue": "9"},
                       {"name": "losses", "displayValue": "3"}, {"name": "ties", "displayValue": "1"}]}]}}]}]}


def test_replay_forecast_lock_export(tmp_path, monkeypatch, no_network):
    rng = np.random.default_rng(3)
    games, weeks, game_day = _league(rng)
    params = ModelParams()
    history = {}
    state, records = replay(games, params.rating, history=history, history_season=SEASON)
    assert len(records) == 40 and len(history) == 10
    assert sum(state.record_of(SEASON, t)[2] for t in TEAMS) == 2  # the tie, on both teams' records

    upcoming = games[games["state"] == "pre"]
    forecasts = forecast_upcoming(state, upcoming, params)
    f = forecasts["up0"]
    assert 0 < f["p_home"] < 1 and f["week"] == 11
    assert abs(sum(s["margin"] for s in f["steps"]) - f["margin"]) < 0.05  # the breakdown adds up
    assert abs(f["home_pts"] - f["away_pts"] - f["margin"]) < 0.11
    assert next(s for s in forecasts["up1"]["steps"] if s["label"] == "Home field")["margin"] == 0  # neutral site
    assert next(s for s in f["steps"] if s["label"] == "Home field")["margin"] > 0

    home_abbr = config.teams()[TEAMS[0]].abbr
    monkeypatch.setattr(espn, "standings", lambda: _standings_feed(home_abbr))
    now = dt.datetime.fromisoformat(f["tip_utc"]) - dt.timedelta(hours=3)
    store.append_jsonl("predictions.jsonl", [{**{k: f[k] for k in ("game_id", "tip_utc", "date", "season", "home_id", "away_id",
                                                                    "p_home", "home_pts", "away_pts", "margin", "total", "steps")},
                                               "basis": "early", "locked_at": now.isoformat(), "players": {"home": [], "away": []},
                                               "benchmarks": {"fpi_home": 0.6}, "model_version": "t"}])
    # a game called off: ESPN marks it final, not completed, 0-0
    off = _game("pp1", game_day, 11, TEAMS[4], TEAMS[5], 0, 0)
    off.update(completed=False, status_detail="Postponed")
    games = pd.concat([games, pd.DataFrame([off])[GAME_COLUMNS]], ignore_index=True)
    injuries = {"77": {"team_id": TEAMS[0], "athlete_id": "77", "name": "Star Qb", "pos": "QB", "status": "Questionable",
                       "injury": "Ankle"},
                "78": {"team_id": TEAMS[0], "athlete_id": "78", "name": "Big Lineman", "pos": "OT", "status": "Active"}}
    rosters = {TEAMS[0]: [{"id": "77", "displayName": "Star Qb", "position": {"abbreviation": "QB"}, "jersey": "9", "unit": "offense"},
                          {"id": "78", "displayName": "Big Lineman", "position": {"abbreviation": "OT"}, "jersey": "70", "unit": "offense"},
                          {"id": "90", "displayName": "Edge Rusher", "position": {"abbreviation": "DE"}, "jersey": "90", "unit": "defense"}]}
    availability = Availability(injuries=injuries, rosters=rosters)
    out = tmp_path / "site"
    digest = site.export(games, state, forecasts, store.read_jsonl("predictions.jsonl"), params, availability, history, now,
                         out_dir=out, weeks=weeks, season=SEASON)
    assert digest

    index = json.loads((out / "days" / "index.json").read_text())
    assert index["current_week"] == {"season_type": 2, "week": 11}
    assert [w["week"] for w in index["weeks"]] == list(range(1, 12))
    week = json.loads((out / "weeks" / "2-11.json").read_text())
    assert week["label"] == "Week 11" and {g["id"] for g in week["games"]} == {"up0", "up1", "pp1"}
    card = next(g for g in week["games"] if g["id"] == "up0")
    assert card["forecast"]["source"] == "live" and card["lock"] == "early" and card["week_label"] == "Week 11"
    called_off = next(g for g in week["games"] if g["id"] == "pp1")
    assert called_off["postponed"] and called_off["home_pts"] is None and "forecast" not in called_off

    # every game of the season has a page; injuries only for games not yet played
    detail = json.loads((out / "games" / "up0.json").read_text(encoding="utf-8"))
    assert detail["current"]["game_id"] == "up0" and "early" in detail["locks"]
    # a player ESPN lists as "Active" again is cleared: not on the report
    assert [(i["status"], i["pos"]) for i in detail["injuries"]["home"]] == [("Questionable", "QB")]
    played = json.loads((out / "games" / "g0-0.json").read_text(encoding="utf-8"))
    assert played["current"] is None and played["injuries"] == {"home": [], "away": []} and played["has_page"]

    row = json.loads((out / "standings.json").read_text(encoding="utf-8"))["conferences"][0]["divisions"][0]["teams"][0]
    assert row["ties"] == "1" and len(row["form"]) == 5 and all(g["result"] in ("W", "L", "T") for g in row["form"])
    assert row["next"]["id"] == "up0" and row["next"]["home"] and 0 < row["next"]["p_win"] < 1

    team = json.loads((out / "teams" / f"{home_abbr}.json").read_text(encoding="utf-8"))
    assert [p["unit"] for p in team["roster"]] == ["offense", "offense", "defense"]
    assert next(p for p in team["roster"] if p["id"] == "77")["status"] == "Questionable" and team["history"]
    assert next(p for p in team["roster"] if p["id"] == "78")["status"] is None
    ratings = json.loads((out / "ratings.json").read_text(encoding="utf-8"))
    assert len(ratings["teams"]) == 32 and ratings["teams"][0]["rank"] == 1
    assert ratings["teams"][0]["net"] >= ratings["teams"][-1]["net"]

    meta = json.loads((out / "meta.json").read_text(encoding="utf-8"))
    assert meta["season"] == SEASON and meta["content_hash"] == digest and meta["lock_windows"]["final_start_min"] == 75
    # exporting the same thing again gives the same hash (no needless redeploys)
    assert site.export(games, state, forecasts, store.read_jsonl("predictions.jsonl"), params, availability, history,
                       now + dt.timedelta(minutes=5), out_dir=out, weeks=weeks, season=SEASON) == digest


def test_ties_grade_as_half(monkeypatch):
    from nfl_predictor.tracking import grade

    games = pd.DataFrame([_game("t1", dt.date(2026, 11, 1), 9, TEAMS[0], TEAMS[1], 23, 23),
                          _game("w1", dt.date(2026, 11, 1), 9, TEAMS[2], TEAMS[3], 30, 10)])
    lock = {"basis": "final", "locked_at": "x", "tip_utc": "2026-11-01T18:00:00+00:00", "date": "2026-11-01", "home_id": "1",
            "away_id": "2", "p_home": 0.7, "home_pts": 24, "away_pts": 20, "margin": 4, "total": 44, "benchmarks": {}}
    graded = grade.graded_rows([lock | {"game_id": "t1"}, lock | {"game_id": "w1"}], games)
    tie = graded.set_index("game_id").loc["t1"]
    assert tie["won"] == 0.5 and tie["tie"] and tie["correct"] is None
    summary = grade.summarize(graded, [])
    assert summary["model"]["accuracy"] == 0.75  # one right, one tie (half)
    assert abs(summary["model"]["brier"] - ((0.7 - 0.5) ** 2 + 0.3 ** 2) / 2) < 1e-9


def test_injury_lookup_by_id_then_name_and_never_for_another_team():
    a, b = TEAMS[0], TEAMS[1]
    injuries = {
        "77": {"team_id": a, "athlete_id": "77", "status": "Out", "name": "Ann Id"},
        name_key(a, "Jamir Watkins"): {"team_id": a, "athlete_id": None, "status": "Out", "name": "Jamir Watkins"},
        "88": {"team_id": b, "athlete_id": "88", "status": "Out", "name": "Traded Guy"},
    }
    av = Availability(injuries=injuries, rosters={})
    assert av.injury_for(a, "77")["status"] == "Out"  # by id
    assert av.injury_for(a, "4606840", "Jamir  Watkins")["status"] == "Out"  # no id in the feed: by name, same team
    assert av.injury_for(a, "88", "Traded Guy") is None  # listed for his old team: ignored
    assert av.injury_for(a, "99", "Healthy") is None
