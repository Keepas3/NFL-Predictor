"""Who started each game (store: lineups/{season}.csv) and who dressed (actives/{season}.csv), how
regular each starter is, and how much of a team's usual lineup sat out.

Players are grouped by position: offense OL, REC (wide receivers and tight ends) and RB; defense
DL, LB and DB. Quarterbacks have their own layer (quarterbacks.py); kickers and punters are left out.

A player's start rate r for his team is an exponential average over the team's games: after each
game r <- (1 - alpha) r + alpha * [started]. A regular missed a game if he didn't dress: on the
inactive list (published 90 minutes before kickoff), a reserve list, or gone from the team. Not
starting isn't enough, since which receivers, backs and defensive backs "start" depends on the first
play's formation. A team's missing value in a group is the total r of its regulars there who sat.

Recent game rosters list only the active roster, so a player on injured reserve and one who was
released look the same there; both count as missing, and his rate fades as the team plays on.
(Dropping players absent from the game roster as "gone" dropped every injured-reserve player too,
and scored worse.)

The injury fit (`InjuryFit`) turns missing values into points: one number per group (or one per
side, pooled), fitted on what the ratings got wrong, with a much longer memory than the ratings,
since what a missing starter costs is a league-wide constant and each game says little about it.

Before a game that hasn't happened, `expected_missing` counts the regulars the injury report
rules out (or who left the roster).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from nfl_predictor.model.quarterbacks import OUT_STATUSES

OFFENSE_GROUPS = ("OL", "REC", "RB")
DEFENSE_GROUPS = ("DL", "LB", "DB")
GROUPS = OFFENSE_GROUPS + DEFENSE_GROUPS
POSITION_GROUP = {
    "OT": "OL", "T": "OL", "OG": "OL", "G": "OL", "C": "OL", "OL": "OL",
    "WR": "REC", "TE": "REC",
    "RB": "RB", "FB": "RB", "HB": "RB",
    "DE": "DL", "DT": "DL", "NT": "DL", "DL": "DL",
    "LB": "LB", "OLB": "LB", "ILB": "LB", "MLB": "LB",
    "CB": "DB", "S": "DB", "FS": "DB", "SS": "DB", "DB": "DB",
}
MIN_RATE = 0.02  # start rates below this are dropped
MEAN_RATE = 0.02  # per team-game: the league average missing value follows about the last 50


@dataclass
class LineupData:
    starters: dict[tuple[str, str], set[str]] = field(default_factory=dict)  # (game, team) -> grouped starters
    active: dict[tuple[str, str], set[str]] = field(default_factory=dict)  # (game, team) -> everyone who dressed
    groups: dict[str, str] = field(default_factory=dict)  # athlete -> group (latest listing)
    names: dict[str, str] = field(default_factory=dict)  # athlete -> full name (box scores), else ESPN's short one


def build(lineups: pd.DataFrame, actives: pd.DataFrame | None = None, box: pd.DataFrame | None = None) -> LineupData:
    """`box` (optional) only supplies full names: ESPN's game rosters carry just last names."""
    out = LineupData()
    if lineups is None or lineups.empty:
        return out
    df = lineups.copy()
    df["group"] = df["pos"].map(POSITION_GROUP)
    df = df[df["group"].notna()].sort_values(["date", "game_id"], kind="stable")
    for aid, group, name in zip(df["athlete_id"], df["group"], df["name"]):
        out.groups[aid] = group
        out.names[aid] = name
    for key, ids in df.groupby(["game_id", "team_id"], sort=False)["athlete_id"]:
        out.starters[key] = set(ids)
    if box is not None and not box.empty:
        b = box[box["athlete_id"].isin(out.groups) & box["name"].notna()]
        out.names.update(dict(zip(b["athlete_id"], b["name"])))  # in date order: the latest spelling wins
    if actives is not None and not actives.empty:
        for game_id, team_id, ids in zip(actives["game_id"], actives["team_id"], actives["active_ids"]):
            out.active[(game_id, team_id)] = set(str(ids).split())
    return out


def empty_groups() -> dict[str, float]:
    return {g: 0.0 for g in GROUPS}


@dataclass
class Regulars:
    """Running start rates: team -> {athlete: r}."""

    alpha: float
    groups: dict[str, str]
    rates: dict[str, dict[str, float]] = field(default_factory=dict)

    def missing(self, team_id: str, active: set[str]) -> dict[str, float]:
        """Each group's total start rate of the team's regulars who didn't dress for the game."""
        out = empty_groups()
        for aid, r in self.rates.get(team_id, {}).items():
            if aid not in active:
                out[self.groups[aid]] += r
        return out

    def update(self, team_id: str, started: set[str]) -> None:
        rates = self.rates.setdefault(team_id, {})
        for aid in list(rates):
            rates[aid] *= 1 - self.alpha
        for aid in started:
            if aid in self.groups:
                rates[aid] = rates.get(aid, 0.0) + self.alpha
        for aid in [a for a, r in rates.items() if r < MIN_RATE]:
            del rates[aid]


class InjuryFit:
    """Points per missing starter, by group: ridge regression of the ratings' errors on missing
    values, kept as running sums that decay by exp(-xi * days). Columns are the six groups, or
    two (offense, defense) when pooled. For one side's score the features are its offense's
    missing values and the opposing defense's."""

    def __init__(self, xi: float, ridge: float, pooled: bool = False):
        self.xi, self.ridge, self.pooled = xi, ridge, pooled
        self.columns = ("OFF", "DEF") if pooled else GROUPS
        k = len(self.columns)
        self.A = np.zeros((k, k))
        self.b = np.zeros(k)
        self.day: int | None = None
        self._mean_sum = empty_groups()
        self._mean_weight = 0.0
        self._coefs: dict[str, float] | None = None

    def advance(self, day_ordinal: int) -> None:
        if self.day is not None and day_ordinal > self.day and self.xi > 0:
            factor = math.exp(-self.xi * (day_ordinal - self.day))
            self.A *= factor
            self.b *= factor
            self._coefs = None
        if self.day is None or day_ordinal > self.day:
            self.day = day_ordinal

    def features(self, attack: dict[str, float], defense: dict[str, float]) -> np.ndarray:
        if self.pooled:
            return np.array([sum(attack[g] for g in OFFENSE_GROUPS), sum(defense[g] for g in DEFENSE_GROUPS)])
        return np.array([attack[g] for g in OFFENSE_GROUPS] + [defense[g] for g in DEFENSE_GROUPS])

    def add(self, attack: dict[str, float], defense: dict[str, float], error: float) -> None:
        """One side's score: `error` = its points minus what the ratings predicted with nobody missing."""
        x = self.features(attack, defense)
        self.A += np.outer(x, x)
        self.b += x * error
        self._coefs = None

    def observe(self, values: dict[str, float]) -> None:
        """Track the league average missing value (for the average game's points)."""
        self._mean_weight = (1 - MEAN_RATE) * self._mean_weight + MEAN_RATE
        for g, v in values.items():
            self._mean_sum[g] = (1 - MEAN_RATE) * self._mean_sum[g] + MEAN_RATE * v

    @property
    def mean(self) -> dict[str, float]:
        return {g: v / self._mean_weight for g, v in self._mean_sum.items()} if self._mean_weight else empty_groups()

    def coefs(self) -> dict[str, float]:
        """Points per unit missing, by group: offensive groups on the team's own score (negative when
        a missing starter costs points), defensive groups on the opponent's (positive)."""
        if self._coefs is None:
            x = np.linalg.solve(self.A + self.ridge * np.eye(len(self.b)), self.b)
            if self.pooled:
                self._coefs = {g: float(x[0] if g in OFFENSE_GROUPS else x[1]) for g in GROUPS}
            else:
                self._coefs = {g: float(v) for g, v in zip(self.columns, x)}
        return self._coefs


def expected_missing(team_id: str, regulars: Regulars, availability, names: dict[str, str] | None = None) -> tuple[dict[str, float], list[dict]]:
    """A team's missing value per group for its next game: the regulars the injury report rules out
    (Out, Doubtful, a reserve list) or who are no longer on the roster, as in the replay.
    Questionable counts as playing. Returns (values, those players: {"id", "name", "group", "rate", "status"})."""
    roster = (availability.rosters.get(team_id) if availability is not None else None) or []
    roster_ids = {str(a["id"]) for a in roster if a.get("id")}
    values = empty_groups()
    out_players = []
    for aid, r in regulars.rates.get(team_id, {}).items():
        group = regulars.groups[aid]
        name = (names or {}).get(aid)
        injury = availability.injury_for(team_id, aid, name) if availability is not None else None
        status = (injury or {}).get("status")
        gone = bool(roster_ids) and aid not in roster_ids
        if (status or "").strip().lower() in OUT_STATUSES or gone:
            values[group] += r
            out_players.append({"id": aid, "name": name, "group": group, "rate": r,
                                "status": status or "Not on the roster"})
    return values, out_players
