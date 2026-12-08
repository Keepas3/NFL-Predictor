import itertools
import math

import numpy as np

from nfl_predictor.model.ratings import RatingParams, RatingState, norm_cdf


def _simulate(rng, teams, off, deff, home, n_rounds=6, noise=7.0):
    games = []
    for _ in range(n_rounds):
        for h, a in itertools.permutations(teams, 2):
            pts_h = 22 + home / 2 + off[h] - deff[a] + rng.normal(0, noise)
            pts_a = 22 - home / 2 + off[a] - deff[h] + rng.normal(0, noise)
            games.append((h, a, pts_h, pts_a))
    return games


def test_ridge_recovers_known_ratings_on_a_synthetic_league():
    rng = np.random.default_rng(1)
    teams = [str(i) for i in range(12)]
    off = {t: rng.normal(0, 4) for t in teams}
    deff = {t: rng.normal(0, 4) for t in teams}
    home = 2.0
    state = RatingState(teams, RatingParams(xi=0.0, ridge=0.5))
    state.advance(1, 2025)
    for h, a, ph, pa in _simulate(rng, teams, off, deff, home, n_rounds=20):
        state.add_game(h, a, ph, pa, neutral=False)
    r = state.solve()
    true_net = np.array([off[t] + deff[t] for t in teams])
    est_net = np.array([r.team(t).net for t in teams])
    assert np.corrcoef(true_net, est_net)[0, 1] > 0.97
    assert np.corrcoef([off[t] for t in teams], [r.team(t).off for t in teams])[0, 1] > 0.9
    assert abs(r.home - home) < 0.8
    # mu is only identified together with the average offense and defense


def test_predict_is_symmetric_at_neutral_site():
    teams = ["1", "2"]
    state = RatingState(teams, RatingParams(xi=0.0))
    state.advance(1, 2025)
    for _ in range(20):
        state.add_game("1", "2", 27, 17, neutral=False)
        state.add_game("2", "1", 20, 24, neutral=False)
    r = state.solve()
    a = r.predict("1", "2", neutral=True)
    b = r.predict("2", "1", neutral=True)
    assert math.isclose(a["margin"], -b["margin"], abs_tol=1e-9)
    assert math.isclose(a["total"], b["total"], abs_tol=1e-9)
    assert a["margin"] > 0  # team 1 is better
    assert a["home_court_pts"] == 0.0
    home = r.predict("2", "1", neutral=False)
    assert home["margin"] > b["margin"]  # home field helps


def test_neutral_games_do_not_feed_home_field():
    state = RatingState(["1", "2"], RatingParams(xi=0.0, ridge=1.0))
    state.advance(1, 2025)
    for _ in range(30):
        state.add_game("1", "2", 24, 20, neutral=True)
        state.add_game("2", "1", 20, 24, neutral=True)
    assert abs(state.solve().home) < 1e-3


def test_decay_and_season_carry_shrink_old_weight():
    state = RatingState(["1", "2"], RatingParams(xi=0.01, season_carry=0.5))
    state.advance(0, 2025)
    state.add_game("1", "2", 24, 20, False)
    w0 = state.weight_total
    state.advance(100, 2025)
    assert math.isclose(state.weight_total, w0 * math.exp(-1.0))
    state.advance(100, 2026)
    assert math.isclose(state.weight_total, w0 * math.exp(-1.0) * 0.5)


def test_norm_cdf():
    assert math.isclose(norm_cdf(0.0), 0.5)
    assert 0.84 < norm_cdf(1.0) < 0.842
