"""Past seasons: playoff finishes, final standings fetched once, and the seasons/ export."""

import json

import pandas as pd

from nfl_predictor import config, store
from nfl_predictor.export import site
from nfl_predictor.ingest import espn, sync
from nfl_predictor.store import GAME_COLUMNS

TEAMS = sorted(config.teams())


def _game(gid, date, season_type, week, home, away, home_pts, away_pts, season=2024):
    row = {c: None for c in GAME_COLUMNS}
    row.update(game_id=gid, season=season, season_type=season_type, week=week, date=date, tip_utc=f"{date}T23:00:00+00:00",
               state="post", completed=True, home_id=home, away_id=away, home_pts=home_pts, away_pts=away_pts, periods=4,
               neutral=season_type == 3 and week == 5, has_box=True)
    return row


def _playoffs() -> pd.DataFrame:
    """Team 0 wins four rounds (Super Bowl in week 5, as ESPN numbers it after the Pro Bowl week); teams 1-4 go out
    one round each; team 9 only played the regular season."""
    champ = TEAMS[0]
    rows = [_game(f"p{w}", f"2025-01-{10 + 7 * i:02d}", 3, w, champ, TEAMS[1 + i], 27, 20)
            for i, w in enumerate((1, 2, 3, 5))]
    rows.append(_game("r1", "2024-12-29", 2, 17, TEAMS[0], TEAMS[9], 20, 20))  # a tie
    return pd.DataFrame(rows)[GAME_COLUMNS]


def test_playoff_finish():
    finish = site._playoff_finish(_playoffs())
    abbr = lambda i: config.teams()[TEAMS[i]].abbr  # noqa: E731
    assert finish[abbr(0)] == "Won Super Bowl"
    assert finish[abbr(1)] == "Lost Wild Card"
    assert finish[abbr(2)] == "Lost Divisional Round"
    assert finish[abbr(3)] == "Lost Conf. Championship"
    assert finish[abbr(4)] == "Lost Super Bowl"
    assert abbr(9) not in finish  # missed the playoffs


def _standings_feed(n_teams=4):
    def division(conf, name):
        return {"name": f"{conf} {name}", "standings": {"entries": [
            {"team": {"abbreviation": f"{conf[0]}{name[0]}{i}", "displayName": f"{conf} {name} {i}"},
             "stats": [{"name": "wins", "displayValue": str(12 - i)}, {"name": "losses", "displayValue": str(5 + i)},
                       {"name": "ties", "displayValue": "0"}]}
            for i in range(n_teams)]}}
    return {"children": [{"name": conf, "abbreviation": conf, "children": [division(conf, d) for d in ("East", "North", "South", "West")]}
                         for conf in ("AFC", "NFC")]}


def test_past_standings_are_fetched_once(monkeypatch):
    calls = []
    monkeypatch.setattr(espn, "standings", lambda ttl_seconds=None, season=None: calls.append(season) or _standings_feed())
    first = sync.sync_past_standings([2023, 2024])
    assert calls == [2023, 2024] and store.standings_path(2024).exists()
    assert first[2024][0]["divisions"][0]["teams"][0]["wins"] == "12"  # best record first
    again = sync.sync_past_standings([2023, 2024])
    assert calls == [2023, 2024] and again == first  # served from the state folder


def test_incomplete_standings_are_not_stored(monkeypatch):
    monkeypatch.setattr(espn, "standings", lambda ttl_seconds=None, season=None: _standings_feed(3))
    assert sync.sync_past_standings([2023]) == {}
    assert not store.standings_path(2023).exists()


def test_archive_export(tmp_path):
    games = _playoffs()
    champ = config.teams()[TEAMS[0]].abbr
    conferences = [{"name": "AFC", "abbr": "AFC", "divisions": [{"name": "AFC East", "teams": [{"abbr": champ, "wins": "13"}]}]}]
    site._archive(tmp_path, games, 2026, {2024: conferences})
    index = json.loads((tmp_path / "seasons" / "index.json").read_text())
    assert index["current"] == 2026 and index["seasons"][0] == {"season": 2024, "label": "2024", "first": "2024-12-29", "last": "2025-01-31"}
    played = json.loads((tmp_path / "seasons" / "2024" / "games.json").read_text())["games"]
    assert len(played) == len(games) and played[0]["date"] <= played[-1]["date"]
    assert played[-1]["week_label"] == "Super Bowl" and played[0]["week_label"] == "Week 17"
    row = json.loads((tmp_path / "seasons" / "2024" / "standings.json").read_text())["conferences"][0]["divisions"][0]["teams"][0]
    assert row["playoffs"] == "Won Super Bowl" and row["next"] is None and row["form"][-1]["result"] == "T"
