"""Parsers against recorded NFL responses (tests/fixtures, slimmed the way espn.py caches them)."""

from conftest import load_fixture

from nfl_predictor.ingest import espn, parse


def test_scoreboard_rows_for_a_week():
    rows = parse.parse_scoreboard(load_fixture("scoreboard_2026_w13.json"))
    assert len(rows) == 14
    assert all(r["season"] == 2026 and r["season_type"] == 2 and r["week"] == 13 for r in rows)
    snf = next(r for r in rows if r["game_id"] == "401873108")
    assert (snf["home_id"], snf["away_id"]) == ("26", "6")
    assert snf["state"] == "pre" and snf["home_pts"] is None and not snf["neutral"]
    # filed under the US Eastern date of kickoff, though it is the next day in UTC
    assert snf["tip_utc"] == "2026-12-08T01:15:00+00:00" and snf["date"] == "2026-12-07"
    finished = [r for r in rows if r["state"] == "post"]
    assert finished and all(r["home_pts"] is not None and r["periods"] for r in finished)


def test_calendar_weeks():
    weeks = parse.parse_calendar(load_fixture("scoreboard_2026_w13.json"))
    regular = [w for w in weeks if w["season_type"] == 2]
    playoffs = [w for w in weeks if w["season_type"] == 3]
    assert [w["week"] for w in regular] == list(range(1, 19))
    assert playoffs[-1]["label"] == "Super Bowl"
    w13 = next(w for w in regular if w["week"] == 13)
    assert w13["start"] <= "2026-12-07" <= w13["end"]
    assert all(a["start"] <= b["start"] for a, b in zip(weeks, weeks[1:]))


def test_team_box():
    teams = parse.parse_team_box(load_fixture("summary_final_401873096.json"))
    assert set(teams) == {"12", "14"}
    kc = teams["12"]
    assert (kc["pass_cmp"], kc["pass_att"]) == (28, 43)  # "28/43"
    assert (kc["third_conv"], kc["third_att"]) == (9, 16)  # "9-16"
    assert (kc["penalties"], kc["penalty_yds"]) == (7, 83)
    assert kc["possession_sec"] == 32 * 60 + 4  # "32:04"
    assert kc["yards"] == 399 and kc["turnovers"] == 2
    assert all(v is not None for v in teams["14"].values())


def test_player_box_one_row_per_player_with_every_group():
    rows = parse.parse_player_box(load_fixture("summary_final_401873096.json"), "401873096", "2026-12-06")
    assert len({(r["team_id"], r["athlete_id"]) for r in rows}) == len(rows)
    mahomes = next(r for r in rows if r["name"] == "Patrick Mahomes")
    assert mahomes["team_id"] == "12"  # (ESPN leaves positions out of box scores)
    assert (mahomes["pass_cmp"], mahomes["pass_att"], mahomes["pass_yds"]) == (28, 43, 315)
    assert mahomes["rush_yds"] == 26  # the same row carries his rushing line
    assert mahomes["rec"] is None
    kickers = [r for r in rows if r["fga"] is not None]
    assert kickers and all(r["kick_pts"] is not None for r in kickers)


def test_pregame_benchmarks_from_the_home_side():
    pre = parse.parse_pregame(load_fixture("summary_pre_401873109.json"))
    assert pre["fpi_home"] == 0.293  # ESPN FPI for the home team (id 17)
    assert pre["market_spread_home"] == 5.5  # home team a 5.5-point underdog
    assert pre["market_total"] == 39.5
    assert pre["market_provider"] == "DraftKings"
    assert pre["ml_away"] < 0 < pre["ml_home"]


def test_injury_rows():
    rows = parse.parse_injury_list(load_fixture("injuries.json"))
    assert rows
    assert all(r["team_id"] and r["status"] for r in rows)
    assert all(isinstance(r["athlete_id"], str) and r["athlete_id"].isdigit() for r in rows)
    assert {"Out", "Questionable"} & {r["status"] for r in rows}


def test_athlete_id_when_espn_leaves_it_out():
    assert espn.athlete_id({"links": [{"href": "https://www.espn.com/nfl/player/_/id/4870808/jeremiyah-love"}]}) == "4870808"
    assert espn.athlete_id({"uid": "s:20~l:28~a:3975"}) == "3975"
    assert espn.athlete_id({"id": 42}) == "42"
    assert espn.athlete_id({"displayName": "Nobody"}) is None
    row = parse.parse_injury_list({"injuries": [{"id": "1", "injuries": [{"status": "Out", "athlete": {"displayName": "X"}}]}]})[0]
    assert row["athlete_id"] is None  # never the string "None"


def test_standings_by_division():
    conferences = parse.parse_standings(load_fixture("standings_divisions.json"))
    assert [c["abbr"] for c in conferences] == ["AFC", "NFC"]
    divisions = [d for c in conferences for d in c["divisions"]]
    assert len(divisions) == 8 and all(len(d["teams"]) == 4 for d in divisions)
    first = divisions[0]["teams"][0]
    assert first["abbr"] and first["wins"].isdigit() and first["ties"] is not None
    # best record first within a division
    shares = [parse._win_share(t) for t in divisions[0]["teams"]]
    assert shares == sorted(shares, reverse=True)


def test_roster_is_flattened_with_its_unit():
    roster = load_fixture("roster_kc.json")
    units = {a["unit"] for a in roster["athletes"]}
    assert "offense" in units and "defense" in units
    assert all(a["id"] and a["position"]["abbreviation"] for a in roster["athletes"])


def test_win_share_counts_ties_as_half():
    assert parse._win_share({"wins": "8", "losses": "3", "ties": "1"}) == 8.5 / 12


def test_first_line_skips_live_and_empty_lines():
    lines = [
        {"provider": {"name": "Bet 365"}, "spread": None, "overUnder": None},
        {"provider": {"name": "ESPN Bet - Live Odds"}, "spread": -2.5, "overUnder": 27.5},
        {"provider": {"name": "ESPN BET"}, "spread": 1.5, "overUnder": 44.5,
         "homeTeamOdds": {"moneyLine": 105}, "awayTeamOdds": {"moneyLine": -125}},
    ]
    line = parse.first_line(lines)
    assert line == {"market_spread_home": 1.5, "market_total": 44.5, "market_provider": "ESPN BET",
                    "ml_home": 105.0, "ml_away": -125.0}
    assert parse.first_line([]) == {}
