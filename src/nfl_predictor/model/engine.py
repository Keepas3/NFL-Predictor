"""Replay history in date order, keeping the model's state current.

`replay` walks finished games day by day. Before each day's games it records what the
model knew (the ratings' forecast and both teams' records); after them it feeds the
results in. The backtest scores those records; the live predictor takes the final state.
"""

from __future__ import annotations

import datetime as dt
from collections import defaultdict
from dataclasses import dataclass, field

import pandas as pd

from nfl_predictor import config, store
from nfl_predictor.model import quarterbacks
from nfl_predictor.model.quarterbacks import QbData
from nfl_predictor.model.ratings import RatingParams, Ratings, RatingState


@dataclass
class ReplayState:
    ratings: RatingState
    records: dict[tuple[int, str], list[int]] = field(default_factory=lambda: defaultdict(lambda: [0, 0, 0]))
    last_day: dt.date | None = None
    last_season: int | None = None
    qb: QbData = field(default_factory=QbData)  # who played quarterback (empty: layer off)

    def ratings_on(self, day: dt.date, season: int) -> Ratings:
        """Ratings as of the morning of `day` (decays the state forward; never backward)."""
        self.ratings.advance(day.toordinal(), season)
        return self.ratings.solve()

    def record_of(self, season: int, team_id: str) -> tuple[int, int, int]:
        w, l, t = self.records[(season, team_id)]
        return w, l, t


def record_text(w: int, l: int, t: int = 0) -> str:
    """'9-4', or '9-4-1' once a team has a tie."""
    return f"{w}-{l}-{t}" if t else f"{w}-{l}"


def finished_games(games: pd.DataFrame) -> pd.DataFrame:
    done = games[(games["state"] == "post") & games["completed"] & games["home_pts"].notna() & games["away_pts"].notna()].copy()
    done = done[done["home_id"].isin(list(config.teams())) & done["away_id"].isin(list(config.teams()))]
    done["season"] = done["season"].astype(int)
    return done.sort_values(["date", "tip_utc", "game_id"])


def new_state(rating_params: RatingParams, qb: QbData | None = None) -> ReplayState:
    qb = qb or QbData()
    return ReplayState(ratings=RatingState(sorted(config.teams()), rating_params, qb.ids), qb=qb)


def replay(
    games: pd.DataFrame,
    rating_params: RatingParams,
    collect: bool = True,
    history: dict[str, dict[str, float]] | None = None,
    history_season: int | None = None,
    qb: QbData | None = None,
) -> tuple[ReplayState, list[dict]]:
    """Run every finished game through the model.

    `history`, if given, is filled with each game day's morning net ratings ({date: {team_id: net}})
    for game days of `history_season`. `qb`: who played quarterback (quarterbacks.build); built from
    the stored box scores when the rating parameters turn the quarterback layer on and none is given."""
    if qb is None and rating_params.qb_layer:
        qb = quarterbacks.build(store.load_box(), games)
    state = new_state(rating_params, qb)
    done = finished_games(games)
    out: list[dict] = []
    for date_str, day_games in done.groupby("date", sort=True):
        day = dt.date.fromisoformat(date_str)
        season = int(day_games["season"].iloc[0])
        ratings = state.ratings_on(day, season)
        if history is not None and season == history_season:
            history[date_str] = {t: r.net for t, r in ratings.teams.items()}
        rows = list(day_games.itertuples(index=False))
        if collect:
            out.extend(_pregame_record(state, ratings, g, season) for g in rows)
        for g in rows:
            hp, ap = float(g.home_pts), float(g.away_pts)
            state.ratings.add_game(g.home_id, g.away_id, hp, ap, bool(g.neutral),
                                   home_qbs=state.qb.drops.get((g.game_id, g.home_id)),
                                   away_qbs=state.qb.drops.get((g.game_id, g.away_id)))
            if hp == ap:
                state.records[(season, g.home_id)][2] += 1
                state.records[(season, g.away_id)][2] += 1
            else:
                winner, loser = (g.home_id, g.away_id) if hp > ap else (g.away_id, g.home_id)
                state.records[(season, winner)][0] += 1
                state.records[(season, loser)][1] += 1
        state.last_day, state.last_season = day, season
    return state, out


def _pregame_record(state: ReplayState, ratings: Ratings, g, season: int) -> dict:
    # the quarterbacks a forecast before kickoff would have known (quarterbacks.build)
    home_qb, away_qb = state.qb.starters.get((g.game_id, g.home_id)), state.qb.starters.get((g.game_id, g.away_id))
    base = ratings.predict(g.home_id, g.away_id, bool(g.neutral), home_qb, away_qb)
    usual = ratings.predict(g.home_id, g.away_id, bool(g.neutral))
    return {
        "game_id": g.game_id,
        "date": g.date,
        "season": season,
        "season_type": int(g.season_type) if g.season_type == g.season_type else 2,
        "week": int(g.week) if g.week == g.week and g.week is not None else None,
        "home_id": g.home_id,
        "away_id": g.away_id,
        "neutral": bool(g.neutral),
        "home_pts": float(g.home_pts),
        "away_pts": float(g.away_pts),
        "margin": float(g.home_pts) - float(g.away_pts),
        "total": float(g.home_pts) + float(g.away_pts),
        "base_margin": base["margin"],
        "base_total": base["total"],
        # the same with each team's quarterback of its last game: what a QB-blind forecast assumes
        "usual_margin": usual["margin"],
        "home_qb": home_qb,
        "away_qb": away_qb,
        "home_qb_changed": bool(home_qb and ratings.team(g.home_id).qb and home_qb != ratings.team(g.home_id).qb),
        "away_qb_changed": bool(away_qb and ratings.team(g.away_id).qb and away_qb != ratings.team(g.away_id).qb),
        "home_record": state.record_of(season, g.home_id),
        "away_record": state.record_of(season, g.away_id),
    }
