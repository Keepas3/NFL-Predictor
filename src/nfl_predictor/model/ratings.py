"""Team ratings: offense and defense in points per game against an average opponent, and
(when the quarterback layer is on) a rating for every quarterback.

For each game, two observations:
    home_pts - m[home] = mu + h/2 + o[home] + q[home QBs] - d[away]
    away_pts - m[away] = mu - h/2 + o[away] + q[away QBs] - d[home]
(h is 0 at a neutral site, so h is the home-field edge in points of margin; q[...] is the
team's quarterbacks' ratings weighted by their share of its dropbacks, plus `new` times the
share thrown by quarterbacks with fewer than `qb_new_drops` career dropbacks before the game.
m[...] is the injury layer, fitted separately with a longer memory (lineups.InjuryFit): what the
side's missing offensive starters and the opponent's missing defensive starters were worth. So
the ratings are each team at full strength, and mu is the level of a team missing nobody;
`league_pts` adds back what the league's average missing value costs.)

The fit is weighted ridge least squares: every game's weight decays by exp(-xi * days),
and when a new season starts all old weight is multiplied by `season_carry` once.
o and d are pulled toward 0 by `ridge`; quarterback ratings toward 0 by `qb_ridge`.
A quarterback who always plays for one team can't be told apart from its offense by the data,
so the two penalties decide how the offense is split between them; games with a different
quarterback are what separate them. Ratings are relative (the shares of a team-game add up to
one, so a common shift would land in mu): an unknown quarterback is 0, an average one, plus the
fitted `new` for being inexperienced, which is how a debut backup is told apart.
Because the decay is exponential the normal equations can be kept as running sums, so
replaying ten seasons takes seconds and each week's ratings are one small linear solve.

Prediction: both scores, hence margin and total; win probability = Phi(margin / sigma).
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass, field

import numpy as np

from nfl_predictor.model.lineups import DEFENSE_GROUPS, OFFENSE_GROUPS


@dataclass(frozen=True)
class RatingParams:
    xi: float = 0.004  # per day; half-life = ln2/xi (~173 days)
    season_carry: float = 0.6
    ridge: float = 4.0  # o/d penalty, in units of fully-weighted games
    sigma: float = 13.5  # margin standard deviation for win probability
    total_offset: float = 0.0  # added to predicted totals
    qb_ridge: float = 0.0  # quarterback penalty; 0 turns the quarterback layer off
    qb_new_drops: float = 0.0  # below this many career dropbacks a quarterback is "new" (0: no such term)
    inj_alpha: float = 0.0  # start-rate update per team game (lineups.py); 0 turns the injury layer off
    inj_ridge: float = 20.0  # penalty on the injury coefficients, in fully weighted team-games
    inj_xi: float = 0.0005  # per day: the injury fit's decay (half-life ~3.8 years)
    inj_pooled: bool = False  # one coefficient for each side instead of one per position group

    @property
    def qb_layer(self) -> bool:
        return self.qb_ridge > 0

    @property
    def inj_layer(self) -> bool:
        return self.inj_alpha > 0


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


@dataclass
class TeamRating:
    off: float  # points scored per game above league average (with its current quarterback)
    deff: float  # points allowed per game below average (higher = better defense)
    off_base: float | None = None  # the offense without its quarterback (quarterback layer only)
    qb: str | None = None  # the current quarterback: the main one of its last game

    @property
    def net(self) -> float:
        """Points of margin against an average team on a neutral field."""
        return self.off + self.deff


@dataclass
class Ratings:
    mu: float  # league points per team per game
    home: float  # home-field edge, points of margin
    teams: dict[str, TeamRating]
    qbs: dict[str, float] = field(default_factory=dict)  # quarterback ratings (layer on)
    qb_layer: bool = False
    new_qb: float = 0.0  # the fitted effect of an inexperienced quarterback, points per game
    qb_new_drops: float = 0.0
    qb_drops: dict[str, float] = field(default_factory=dict)  # career dropbacks so far
    inj: dict[str, float] = field(default_factory=dict)  # injury layer: points per unit missing, by group
    inj_mean: dict[str, float] = field(default_factory=dict)  # league average missing, by group

    @property
    def league_pts(self) -> float:
        """Points per team per game in an average game. Not mu itself: with quarterback ratings and
        the injury layer, mu is the level of a team with an average-rated (0) quarterback missing nobody."""
        offense = sum(t.off for t in self.teams.values()) / len(self.teams) if self.teams else 0.0
        defense = sum(t.deff for t in self.teams.values()) / len(self.teams) if self.teams else 0.0
        return self.mu + offense - defense + self.missing_effect(self.inj_mean, self.inj_mean)

    def team(self, team_id: str) -> TeamRating:
        return self.teams.get(team_id) or TeamRating(0.0, 0.0)

    def is_new(self, athlete_id: str | None) -> bool:
        return self.qb_new_drops > 0 and self.qb_drops.get(athlete_id or "", 0.0) < self.qb_new_drops

    def qb_value(self, athlete_id: str | None) -> float:
        """A quarterback's rating, points per game against an average one (an unknown one: 0 + new)."""
        return self.qbs.get(athlete_id or "", 0.0) + (self.new_qb if self.is_new(athlete_id) else 0.0)

    def offense(self, team_id: str, qb: str | None = None) -> float:
        """A team's offense with quarterback `qb` (None: its current one)."""
        t = self.team(team_id)
        if not self.qb_layer or qb is None or t.off_base is None:
            return t.off
        return t.off_base + self.qb_value(qb)

    def missing_effect(self, attack: dict[str, float] | None, defense: dict[str, float] | None) -> float:
        """Points the injury layer adds to one side's score: its offense's missing starters
        (`attack`) and the opposing defense's (`defense`); None counts as the league average."""
        if not self.inj:
            return 0.0
        total = 0.0
        for groups, values in ((OFFENSE_GROUPS, attack), (DEFENSE_GROUPS, defense)):
            values = values if values is not None else self.inj_mean
            total += sum(self.inj.get(g, 0.0) * values.get(g, 0.0) for g in groups)
        return total

    def predict(self, home_id: str, away_id: str, neutral: bool = False,
                home_qb: str | None = None, away_qb: str | None = None,
                home_missing: dict[str, float] | None = None, away_missing: dict[str, float] | None = None) -> dict:
        """`home_missing`/`away_missing`: each team's missing starters by group (lineups.py);
        None counts as the league average."""
        h = 0.0 if neutral else self.home
        th, ta = self.team(home_id), self.team(away_id)
        pts_h = self.mu + h / 2 + self.offense(home_id, home_qb) - ta.deff + self.missing_effect(home_missing, away_missing)
        pts_a = self.mu - h / 2 + self.offense(away_id, away_qb) - th.deff + self.missing_effect(away_missing, home_missing)
        return {
            "home_pts": pts_h,
            "away_pts": pts_a,
            "margin": pts_h - pts_a,
            "total": pts_h + pts_a,
            "home_court_pts": h,
        }


class RatingState:
    """Running weighted normal equations for the points fit."""

    def __init__(self, team_ids: list[str], params: RatingParams, qb_ids: Iterable[str] = ()):
        self.params = params
        self.team_ids = list(team_ids)
        self.index = {t: i for i, t in enumerate(self.team_ids)}
        n = len(self.team_ids)
        self.n = n
        qbs = sorted(set(qb_ids)) if params.qb_layer else []
        self.qb_index = {q: 2 + 2 * n + i for i, q in enumerate(qbs)}
        size = 2 + 2 * n + len(qbs)
        self.new_index = size if qbs and params.qb_new_drops > 0 else None
        size += self.new_index is not None
        self.A = np.zeros((size, size))
        self.b = np.zeros(size)
        self.weight_total = 0.0
        self.day: int | None = None  # ordinal of the last date advanced to
        self.season: int | None = None
        self.last_qb: dict[str, str] = {}  # team -> main quarterback of its last game
        self.qb_drops: dict[str, float] = {}  # quarterback -> career dropbacks so far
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

    def _qb_terms(self, team_id: str, drops: dict[str, float] | None) -> tuple[list[int], list[float]]:
        """The quarterback columns of one team's row, from each quarterback's dropbacks in the game.
        Without a box score the team's last main quarterback is assumed; with no quarterback known
        at all, the row has none."""
        if not self.qb_index:
            return [], []
        counted = bool(drops)
        if not drops:
            last = self.last_qb.get(team_id)
            drops = {last: 1.0} if last else {}
        known = {q: d for q, d in drops.items() if q in self.qb_index and d > 0}
        total = sum(known.values())
        if total <= 0:
            return [], []
        idx = [self.qb_index[q] for q in known]
        val = [d / total for d in known.values()]
        if self.new_index is not None:
            new = sum(d for q, d in known.items() if self.qb_drops.get(q, 0.0) < self.params.qb_new_drops) / total
            if new > 0:
                idx.append(self.new_index)
                val.append(new)
        if counted:
            for q, d in known.items():
                self.qb_drops[q] = self.qb_drops.get(q, 0.0) + d
        self.last_qb[team_id] = max(known, key=known.get)
        return idx, val

    def add_game(self, home_id: str, away_id: str, home_pts: float, away_pts: float, neutral: bool,
                 weight: float = 1.0, home_qbs: dict[str, float] | None = None,
                 away_qbs: dict[str, float] | None = None, home_adjust: float = 0.0, away_adjust: float = 0.0) -> None:
        """`home_qbs`/`away_qbs`: each quarterback's dropbacks in the game (quarterbacks.QbData.drops).
        `home_adjust`/`away_adjust`: what the injury layer says missing starters did to each score;
        taken off before the fit, so the ratings are the teams at full strength."""
        if home_id not in self.index or away_id not in self.index:
            return
        n = self.n
        hi, ai = self.index[home_id], self.index[away_id]
        h = 0.0 if neutral else 0.5
        hq_idx, hq_val = self._qb_terms(home_id, home_qbs)
        aq_idx, aq_val = self._qb_terms(away_id, away_qbs)
        # rows: [mu, h, o..., d..., q..., new]
        for idx, vals, y in (
            ((0, 1, 2 + hi, 2 + n + ai, *hq_idx), (1.0, h, 1.0, -1.0, *hq_val), home_pts - home_adjust),
            ((0, 1, 2 + ai, 2 + n + hi, *aq_idx), (1.0, -h, 1.0, -1.0, *aq_val), away_pts - away_adjust),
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
        p = self.params
        if self.weight_total <= 0:
            self._cache = Ratings(mu=22.0, home=2.0, teams={}, qb_layer=bool(self.qb_index),
                                  qb_new_drops=p.qb_new_drops if self.new_index is not None else 0.0)
            return self._cache
        reg = np.full(len(self.b), p.ridge)
        reg[:2] = 1e-6
        if self.qb_index:
            reg[np.array(list(self.qb_index.values()))] = p.qb_ridge
        if self.new_index is not None:
            reg[self.new_index] = 1.0  # one shared number with plenty of data: barely held back
        x = np.linalg.solve(self.A + np.diag(reg), self.b)
        out = Ratings(mu=float(x[0]), home=float(x[1]), teams={}, qbs={q: float(x[i]) for q, i in self.qb_index.items()},
                      qb_layer=bool(self.qb_index), new_qb=float(x[self.new_index]) if self.new_index is not None else 0.0,
                      qb_new_drops=p.qb_new_drops if self.new_index is not None else 0.0, qb_drops=dict(self.qb_drops))
        for t, i in self.index.items():
            off, deff = float(x[2 + i]), float(x[2 + n + i])
            if self.qb_index:
                qb = self.last_qb.get(t)
                out.teams[t] = TeamRating(off=off + out.qb_value(qb), deff=deff, off_base=off, qb=qb)
            else:
                out.teams[t] = TeamRating(off=off, deff=deff)
        self._cache = out
        return out
