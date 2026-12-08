import json

import pandas as pd

from nfl_predictor import config
from nfl_predictor.export import players, site
from nfl_predictor.live import Availability
from nfl_predictor.store import BOX_COLUMNS


def _teams():
    a, b, c = sorted(config.teams().values(), key=lambda t: t.abbr)[:3]
    return a, b, c


def _game(game_id, season, season_type, week, date, home, away, home_pts, away_pts):
    return {"game_id": game_id, "season": season, "season_type": season_type, "week": week, "date": date,
            "home_id": home.id, "away_id": away.id, "home_pts": home_pts, "away_pts": away_pts,
            "state": "post", "completed": True}


def _line(game_id, date, team, athlete_id, name, **stats):
    row = {c: None for c in BOX_COLUMNS}
    row.update({"game_id": game_id, "date": date, "team_id": team.id, "athlete_id": athlete_id, "name": name, "pos": None}, **stats)
    return row


def _read(root, rel):
    return json.loads((root / rel).read_text(encoding="utf-8"))


def test_player_totals_pages_and_archive(tmp_path):
    a, b, c = _teams()
    games = pd.DataFrame([
        _game("1", 2025, 2, 1, "2025-09-07", a, b, 24, 17),
        _game("2", 2026, 2, 1, "2026-09-13", a, b, 20, 23),
        _game("3", 2026, 2, 2, "2026-09-20", c, a, 10, 31),
        _game("4", 2026, 3, 1, "2027-01-10", a, c, 27, 20),
    ])
    box = pd.DataFrame([
        _line("1", "2025-09-07", a, "100", "Q. Back", pass_cmp=20, pass_att=30, pass_yds=250, pass_td=2, rating=101.2, rush_long=8, rush_att=3, rush_yds=12),
        _line("2", "2026-09-13", a, "100", "Q. Back", pass_cmp=18, pass_att=31, pass_yds=210, pass_int=1, rush_att=2, rush_yds=9, rush_long=6),
        _line("3", "2026-09-20", a, "100", "Q. Back", pass_cmp=25, pass_att=33, pass_yds=320, pass_td=3, rush_att=4, rush_yds=30, rush_long=22),
        _line("4", "2027-01-10", a, "100", "Q. Back", pass_cmp=21, pass_att=29, pass_yds=260, pass_td=2),
        # a pass rusher traded from b to c this season: half sacks add up, both teams kept in order
        _line("2", "2026-09-13", b, "200", "E. Rusher", tackles=4, sacks=1.5),
        _line("3", "2026-09-20", c, "200", "E. Rusher", tackles=3, sacks=0.5),
        # a 2025-only player: in that season's list, no page
        _line("1", "2025-09-07", b, "300", "Old Timer", rec=5, targets=7, rec_yds=60, rec_long=21),
    ])
    roster = {a.id: [{"id": "100", "displayName": "Quinn Back", "position": {"abbreviation": "QB"}, "jersey": "9", "headshot": True},
                     {"id": "400", "displayName": "New Signing", "position": {"abbreviation": "WR"}}]}
    injuries = {"100": {"team_id": a.id, "status": "Questionable", "injury": "Ankle"}}
    availability = Availability(injuries=injuries, rosters=roster)

    players.export_players(tmp_path, site._write, box, games, 2026, availability, site._week_label)

    now = _read(tmp_path, "players.json")
    by_id = {r["id"]: r for r in now["players"]}
    qb = by_id["100"]
    assert (qb["name"], qb["pos"], qb["team"], qb["status"]) == ("Quinn Back", "QB", a.abbr, "Questionable")
    assert (qb["gp"], qb["pass_yds"], qb["pass_td"], qb["pass_int"], qb["rush_long"]) == (2, 530, 3, 1, 22)
    assert "rating" not in qb  # per game only: the site works it out from the totals
    rusher = by_id["200"]
    assert rusher["sacks"] == 2 and rusher["teams"] == [b.abbr, c.abbr] and rusher["team"] == c.abbr
    assert by_id["400"]["gp"] == 0  # on a roster, no game yet
    assert "300" not in by_id
    assert [r["id"] for r in now["post"]] == ["100"] and now["post"][0]["pass_yds"] == 260
    assert now["team_games"][a.abbr] == 2
    assert set(now["page_ids"]) == {"100", "200", "400"}

    page = _read(tmp_path, "players/100.json")
    assert [s["season"] for s in page["seasons"]] == [2025, 2026] and page["post"][0]["gp"] == 1
    assert [g["id"] for g in page["log"]] == ["4", "3", "2"]  # newest first, postseason included
    assert page["log"][0]["week"] == "Wild Card" and page["log"][1]["result"] == "W" and page["log"][1]["score"] == "31-10"
    assert page["log"][1]["home"] is False and page["log"][1]["opp"] == c.abbr
    assert page["past_logs"][0]["season"] == 2025 and page["past_logs"][0]["games"][0]["rating"] == 101.2
    assert page["injury"]["status"] == "Questionable" and page["headshot"] is True
    assert not (tmp_path / "players" / "300.json").exists()

    old = _read(tmp_path, "seasons/2025/players.json")
    assert {r["id"] for r in old["players"]} == {"100", "300"}
    assert next(r for r in old["players"] if r["id"] == "300")["rec_long"] == 21
    assert "status" not in next(r for r in old["players"] if r["id"] == "100")
