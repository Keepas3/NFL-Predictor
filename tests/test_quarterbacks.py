import pandas as pd

from nfl_predictor.live import Availability
from nfl_predictor.model import quarterbacks
from nfl_predictor.model.ratings import RatingParams, RatingState
from nfl_predictor.store import BOX_COLUMNS


def _row(game_id, date, team_id, athlete_id, name, att, sacked=0):
    row = {c: None for c in BOX_COLUMNS}
    row.update(game_id=game_id, date=date, team_id=team_id, athlete_id=athlete_id, name=name, pass_att=att, sacked=sacked)
    return row


GAMES = pd.DataFrame([
    {"game_id": "g1", "season": 2026, "tip_utc": "2026-09-13T17:00:00+00:00"},
    {"game_id": "g2", "season": 2026, "tip_utc": "2026-09-20T17:00:00+00:00"},
    {"game_id": "g3", "season": 2026, "tip_utc": "2026-09-27T17:00:00+00:00"},
])


def test_starters_and_dropbacks():
    box = pd.DataFrame([
        _row("g1", "2026-09-13", "1", "S", "Starter", 30, 2),
        _row("g1", "2026-09-13", "1", "WR", "Trick Play", 1),  # never 10 attempts in a game: not a quarterback
        # hurt early in g2: the backup throws more, but the starter started
        _row("g2", "2026-09-20", "1", "S", "Starter", 6),
        _row("g2", "2026-09-20", "1", "B", "Backup", 24, 1),
        # g3: the starter is out; the backup starts
        _row("g3", "2026-09-27", "1", "B", "Backup", 35),
    ])
    qb = quarterbacks.build(box, GAMES)
    assert qb.ids == ["B", "S"]
    assert qb.drops[("g1", "1")] == {"S": 32.0}
    assert qb.drops[("g2", "1")] == {"B": 25.0, "S": 6.0}
    assert qb.starters[("g1", "1")] == "S"
    assert qb.starters[("g2", "1")] == "S"  # last game's main quarterback played: he started
    assert qb.starters[("g3", "1")] == "B"  # last game's main quarterback (B, most dropbacks) played
    assert qb.team_dropbacks[("1", "B")] == {2026: 60.0}


def test_ratings_tell_the_quarterback_from_the_team():
    """Team 1 scores 30 with S and 16 with B against the same opponents: S rates well above B, and a
    forecast with B is lower than one with S."""
    params = RatingParams(xi=0.0, season_carry=1.0, ridge=4.0, qb_ridge=4.0)
    state = RatingState(["1", "2", "3"], params, ["S", "B", "X", "Y"])
    day = 0
    for week in range(12):
        day += 7
        state.advance(day, 2026)
        qb1 = "S" if week % 3 else "B"
        pts1 = 30.0 if qb1 == "S" else 16.0
        state.add_game("1", "2", pts1, 20.0, False, home_qbs={qb1: 30.0}, away_qbs={"X": 30.0})
        state.add_game("3", "1", 20.0, pts1, False, home_qbs={"Y": 30.0}, away_qbs={qb1: 30.0})
    r = state.solve()
    assert r.qbs["S"] - r.qbs["B"] > 5
    with_s = r.predict("1", "2", home_qb="S")["margin"]
    with_b = r.predict("1", "2", home_qb="B")["margin"]
    assert with_s - with_b > 5
    assert r.team("1").qb == "S"  # main quarterback of its last game
    assert abs(r.team("1").off - (r.team("1").off_base + r.qbs["S"])) < 1e-9


def test_layer_off_is_the_old_model():
    on = RatingState(["1", "2"], RatingParams(ridge=4.0), ["S"])
    off = RatingState(["1", "2"], RatingParams(ridge=4.0))
    for state in (on, off):
        state.advance(1, 2026)
        state.add_game("1", "2", 27.0, 20.0, False, home_qbs={"S": 30.0})
    assert on.solve().predict("1", "2")["margin"] == off.solve().predict("1", "2")["margin"]
    assert not on.solve().qb_layer


def test_new_quarterbacks_get_the_fitted_penalty():
    params = RatingParams(xi=0.0, season_carry=1.0, ridge=4.0, qb_ridge=4.0, qb_new_drops=100.0)
    state = RatingState(["1", "2"], params, ["S", "N"])
    for week in range(10):
        state.advance(week * 7, 2026)
        # every debut-season quarterback (N in his first games) scores less
        qb, pts = ("N", 13.0) if week in (3, 6) else ("S", 24.0)
        state.add_game("1", "2", pts, 20.0, False, home_qbs={qb: 30.0}, away_qbs={"S2": 30.0})
    r = state.solve()
    assert r.new_qb < 0
    assert r.is_new("someone-unseen") and r.qb_value("someone-unseen") == r.new_qb
    assert not r.is_new("S")


def test_expected_starter_follows_the_injury_report():
    box = pd.DataFrame([
        _row("g1", "2026-09-13", "1", "S", "Starter", 30),
        _row("g2", "2026-09-20", "1", "S", "Starter", 28),
        _row("g2", "2026-09-20", "1", "B", "Backup", 12),
    ])
    qb = quarterbacks.build(box, GAMES)
    roster = {"1": [{"id": "S", "displayName": "Starter", "position": {"abbreviation": "QB"}},
                    {"id": "B", "displayName": "Backup", "position": {"abbreviation": "QB"}},
                    {"id": "R", "displayName": "Rookie", "position": {"abbreviation": "QB"}},
                    {"id": "W", "displayName": "Receiver", "position": {"abbreviation": "WR"}}]}
    healthy = Availability(injuries={}, rosters=roster)
    assert quarterbacks.expected_starter("1", "S", qb, healthy, 2026)["id"] == "S"
    questionable = Availability(injuries={"S": {"team_id": "1", "status": "Questionable"}}, rosters=roster)
    assert quarterbacks.expected_starter("1", "S", qb, questionable, 2026)["id"] == "S"
    out = Availability(injuries={"S": {"team_id": "1", "status": "Out"}}, rosters=roster)
    pick = quarterbacks.expected_starter("1", "S", qb, out, 2026)
    assert pick == {"id": "B", "usual": "S", "status": "Out", "reason": "out"}  # B has thrown for this team; R hasn't
    both = Availability(injuries={"S": {"team_id": "1", "status": "Injured Reserve"},
                                  "B": {"team_id": "1", "status": "Doubtful"}}, rosters=roster)
    assert quarterbacks.expected_starter("1", "S", qb, both, 2026)["id"] == "R"
    gone = Availability(injuries={}, rosters={"1": [r for r in roster["1"] if r["id"] != "S"]})
    assert quarterbacks.expected_starter("1", "S", qb, gone, 2026)["reason"] == "not on the roster"
