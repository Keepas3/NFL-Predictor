"""Team ratings: offense and defense in points per game against an average opponent.

For each game, two observations:
    home_pts = mu + h/2 + o[home] - d[away]
    away_pts = mu - h/2 + o[away] - d[home]
(h is 0 at a neutral site, so h is the home-field edge in points of margin.)

The fit is weighted ridge least squares: every game's weight decays by exp(-xi * days),
and when a new season starts all old weight is multiplied by `season_carry` once.
o and d are pulled toward 0 by `ridge`. Because the decay is exponential the normal
equations can be kept as running sums, so replaying ten seasons takes about a second
and each week's ratings are one small linear solve.

Prediction: both scores, hence margin and total; win probability = Phi(margin / sigma).
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class RatingParams:
    xi: float = 0.004  # per day; half-life = ln2/xi (~173 days)
    season_carry: float = 0.6
    ridge: float = 4.0  # o/d penalty, in units of fully-weighted games
    sigma: float = 13.5  # margin standard deviation for win probability
    total_offset: float = 0.0  # added to predicted totals


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


@dataclass
class TeamRating:
    off: float  # points scored per game above league average
    deff: float  # points allowed per game below average (higher = better defense)

    @property
    def net(self) -> float:
        """Points of margin against an average team on a neutral field."""
        return self.off + self.deff


@dataclass
class Ratings:
    mu: float  # league points per team per game
    home: float  # home-field edge, points of margin
    teams: dict[str, TeamRating]

    def team(self, team_id: str) -> TeamRating:
        return self.teams.get(team_id) or TeamRating(0.0, 0.0)

    def predict(self, home_id: str, away_id: str, neutral: bool = False) -> dict:
        h = 0.0 if neutral else self.home
        th, ta = self.team(home_id), self.team(away_id)
        pts_h = self.mu + h / 2 + th.off - ta.deff
        pts_a = self.mu - h / 2 + ta.off - th.deff
        return {
            "home_pts": pts_h,
            "away_pts": pts_a,
            "margin": pts_h - pts_a,
            "total": pts_h + pts_a,
            "home_court_pts": h,
        }


class RatingState:
    """Running weighted normal equations for the points fit."""

    def __init__(self, team_ids: list[str], params: RatingParams):
        self.params = params
        self.team_ids = list(team_ids)
        self.index = {t: i for i, t in enumerate(self.team_ids)}
        n = len(self.team_ids)
        self.n = n
        self.A = np.zeros((2 + 2 * n, 2 + 2 * n))
        self.b = np.zeros(2 + 2 * n)
        self.weight_total = 0.0
        self.day: int | None = None  # ordinal of the last date advanced to
        self.season: int | None = None
        self._cache: Ratings | None = None

    def advance(self, day_ordinal: int, season: int) -> None:
        """Decay everything to `day_ordinal`; apply the season carry on a season change."""
        factor = 1.0
        if self.day is not None and day_ordinal > self.day:
            factor *= math.exp(-self.params.xi * (day_ordinal - self.day))
        if self.season is not None and season != self.season:
            factor *= self.params.season_carry
        if factor != 1.0:
            self.A *= factor
            self.b *= factor
            self.weight_total *= factor
            self._cache = None
        if self.day is None or day_ordinal > self.day:
            self.day = day_ordinal
        self.season = season

    def add_game(self, home_id: str, away_id: str, home_pts: float, away_pts: float, neutral: bool,
                 weight: float = 1.0) -> None:
        if home_id not in self.index or away_id not in self.index:
            return
        n = self.n
        hi, ai = self.index[home_id], self.index[away_id]
        h = 0.0 if neutral else 0.5
        # rows: [mu, h, o..., d...]
        for idx, vals, y in (
            ((0, 1, 2 + hi, 2 + n + ai), (1.0, h, 1.0, -1.0), home_pts),
            ((0, 1, 2 + ai, 2 + n + hi), (1.0, -h, 1.0, -1.0), away_pts),
        ):
            idx_a = np.array(idx)
            v = np.array(vals)
            self.A[np.ix_(idx_a, idx_a)] += weight * np.outer(v, v)
            self.b[idx_a] += weight * v * y
        self.weight_total += weight
        self._cache = None

    def solve(self) -> Ratings:
        if self._cache is not None:
            return self._cache
        n = self.n
        if self.weight_total <= 0:
            self._cache = Ratings(mu=22.0, home=2.0, teams={})
            return self._cache
        reg = np.full(2 + 2 * n, self.params.ridge)
        reg[:2] = 1e-6
        x = np.linalg.solve(self.A + np.diag(reg), self.b)
        teams = {t: TeamRating(off=float(x[2 + i]), deff=float(x[2 + n + i])) for t, i in self.index.items()}
        self._cache = Ratings(mu=float(x[0]), home=float(x[1]), teams=teams)
        return self._cache
