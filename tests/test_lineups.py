import pandas as pd
import pytest

from nfl_predictor.live import Availability
from nfl_predictor.model import lineups
from nfl_predictor.model.ratings import RatingParams, RatingState


def test_build_groups_starters_and_skips_other_positions():
    df = pd.DataFrame([
        {"game_id": "g1", "date": "2026-09-13", "team_id": "1", "athlete_id": "T", "name": "Tackle", "pos": "OT"},
        {"game_id": "g1", "date": "2026-09-13", "team_id": "1", "athlete_id": "W", "name": "Receiver", "pos": "WR"},
        {"game_id": "g1", "date": "2026-09-13", "team_id": "1", "athlete_id": "Q", "name": "Passer", "pos": "QB"},
        {"game_id": "g1", "date": "2026-09-13", "team_id": "1", "athlete_id": "K", "name": "Kicker", "pos": "PK"},
    ])
    actives = pd.DataFrame([{"game_id": "g1", "date": "2026-09-13", "team_id": "1", "active_ids": "T W Q K B"}])
    data = lineups.build(df, actives)
    assert data.starters[("g1", "1")] == {"T", "W"}  # quarterbacks and kickers are other layers' business
    assert data.groups == {"T": "OL", "W": "REC"}
    assert data.active[("g1", "1")] == {"T", "W", "Q", "K", "B"}


def test_start_rates_and_who_sat_out():
    regulars = lineups.Regulars(alpha=0.5, groups={"A": "OL", "B": "OL", "C": "DB", "D": "DB"})
    regulars.update("1", {"A", "C", "D"})
    regulars.update("1", {"A", "C", "D"})
    assert regulars.rates["1"] == {"A": 0.75, "C": 0.75, "D": 0.75}
    regulars.update("1", {"A", "B", "D"})  # C doesn't start, B starts once
    assert regulars.rates["1"] == pytest.approx({"A": 0.875, "B": 0.5, "C": 0.375, "D": 0.875})
    # A and D didn't dress; C dressed without starting (a formation thing): only A and D are missing
    missing = regulars.missing("1", active={"B", "C"})
    assert missing["OL"] == pytest.approx(0.875)
    assert missing["DB"] == pytest.approx(0.875)


def test_expected_missing_follows_the_injury_report_and_roster():
    regulars = lineups.Regulars(alpha=0.5, groups={"A": "OL", "B": "REC", "C": "DB"})
    regulars.rates["1"] = {"A": 1.0, "B": 0.8, "C": 0.5}
    roster = {"1": [{"id": "A"}, {"id": "B"}]}  # C has been released
    availability = Availability(injuries={"A": {"team_id": "1", "status": "Out"},
                                          "B": {"team_id": "1", "status": "Questionable"}}, rosters=roster)
    values, out = lineups.expected_missing("1", regulars, availability)
    assert values == {**lineups.empty_groups(), "OL": 1.0, "DB": 0.5}  # questionable counts as playing
    assert {p["id"]: p["status"] for p in out} == {"A": "Out", "C": "Not on the roster"}


def test_injury_fit_recovers_what_a_missing_starter_costs():
    fit = lineups.InjuryFit(xi=0.0, ridge=1.0)
    zero = lineups.empty_groups()
    for week in range(600):
        line = {**zero, "OL": 1.0 if week % 3 == 0 else 0.0}
        corner = {**zero, "DB": 1.0 if week % 4 == 0 else 0.0}
        # a missing lineman costs his offense 2 points; a missing corner gives the opponent 3
        fit.add(line, corner, -2.0 * line["OL"] + 3.0 * corner["DB"])
    coefs = fit.coefs()
    assert coefs["OL"] == pytest.approx(-2.0, abs=0.1)
    assert coefs["DB"] == pytest.approx(3.0, abs=0.1)
    pooled = lineups.InjuryFit(xi=0.0, ridge=1.0, pooled=True)
    pooled.add({**zero, "REC": 1.0}, zero, -1.5)
    assert pooled.coefs()["REC"] == pooled.coefs()["OL"] == pooled.coefs()["RB"]


def test_ratings_count_missing_starters_only_with_the_layer():
    r = RatingState(["1", "2"], RatingParams(ridge=4.0)).solve()
    zero = lineups.empty_groups()
    line = {**zero, "OL": 1.0}
    assert r.predict("1", "2", home_missing=line, away_missing=zero) == r.predict("1", "2")  # no coefficients: no effect
    r.inj = {**zero, "OL": -2.0}
    assert r.predict("1", "2", home_missing=line, away_missing=zero)["margin"] == pytest.approx(r.predict("1", "2", home_missing=zero, away_missing=zero)["margin"] - 2.0)


def test_adjusted_points_keep_the_ratings_at_full_strength():
    """Taking a known injury effect off the score gives the same ratings as a healthy game."""
    hurt = RatingState(["1", "2"], RatingParams(ridge=4.0))
    healthy = RatingState(["1", "2"], RatingParams(ridge=4.0))
    for state in (hurt, healthy):
        state.advance(1, 2026)
    hurt.add_game("1", "2", 20.0, 17.0, False, home_adjust=-4.0)
    healthy.add_game("1", "2", 24.0, 17.0, False)
    assert hurt.solve().predict("1", "2")["margin"] == pytest.approx(healthy.solve().predict("1", "2")["margin"])
