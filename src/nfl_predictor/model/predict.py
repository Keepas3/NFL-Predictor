"""Turn the ratings' forecast into the published one, with a breakdown of every step.

    margin = team ratings (each with the quarterback of its last game and its usual lineup) + home field
             + quarterbacks (the expected starters instead, when one changes)
             + injuries (other starters ruled out, by the injury report)
    total  = base total + total_offset
    P(home win) = Phi(margin / sigma)

Rest, travel and weather can slot in here as extra steps, each kept only if the backtest
shows it helps.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field

from nfl_predictor import config
from nfl_predictor.model.ratings import RatingParams, norm_cdf


@dataclass
class ModelParams:
    rating: RatingParams = field(default_factory=RatingParams)
    version: str = "0"

    @classmethod
    def load(cls) -> ModelParams:
        raw = config.params()
        return cls(rating=RatingParams(**raw.get("rating", {})), version=raw.get("version", "0"))

    def to_json(self) -> dict:
        return asdict(self)


def combine(params: ModelParams, base: dict, usual: dict | None = None, qbs_only: dict | None = None) -> dict:
    """Final forecast from the base prediction (expected starting quarterbacks, expected missing
    starters). `usual`: the same with each team's quarterback of its last game and its usual lineup;
    `qbs_only`: with the expected quarterbacks but the usual lineups. The differences are the
    Quarterbacks and Injuries steps. Returns numbers + breakdown."""
    usual = usual or base
    qbs_only = qbs_only or base
    margin = base["margin"]
    total = base["total"] + params.rating.total_offset
    steps = [
        {"label": "Team ratings", "margin": usual["margin"] - usual.get("home_court_pts", 0.0)},
        {"label": "Home field", "margin": usual.get("home_court_pts", 0.0)},
    ]
    if abs(qbs_only["margin"] - usual["margin"]) >= 0.005:
        steps.append({"label": "Quarterbacks", "margin": qbs_only["margin"] - usual["margin"]})
    if abs(base["margin"] - qbs_only["margin"]) >= 0.005:
        steps.append({"label": "Injuries", "margin": base["margin"] - qbs_only["margin"]})
    p_home = norm_cdf(margin / params.rating.sigma)
    return {
        "p_home": p_home,
        "margin": margin,
        "total": total,
        "home_pts": (total + margin) / 2,
        "away_pts": (total - margin) / 2,
        "steps": steps,
    }
