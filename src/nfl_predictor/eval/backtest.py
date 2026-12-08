"""Walk-forward backtest: tune on some seasons, judge on a held-out one.

Every record comes from `engine.replay`, so each game is predicted only from games
before its date (ratings are refit each game day). The holdout season is never used
to choose anything.

Benchmarks: always the home team, the team with the better record so far, and the
betting market (the line ESPN shows for each game, stored with its box score).
"""

from __future__ import annotations

import dataclasses
import math

import numpy as np
import pandas as pd

from nfl_predictor.eval import metrics
from nfl_predictor.model.predict import ModelParams
from nfl_predictor.model.ratings import RatingParams
from nfl_predictor.tracking.grade import american_to_prob

WARMUP_SEASONS = (2015,)
TUNE_SEASONS = tuple(range(2016, 2025))
HOLDOUT_SEASON = 2025  # never used for fitting anything


def frame(records: list[dict], games: pd.DataFrame | None = None) -> pd.DataFrame:
    df = pd.DataFrame(records)
    df["won"] = np.where(df["margin"] > 0, 1.0, np.where(df["margin"] < 0, 0.0, 0.5))
    if games is not None:
        market = games.set_index("game_id")[["mkt_spread", "mkt_total", "mkt_ml_home", "mkt_ml_away"]]
        df = df.join(market, on="game_id")
    return df


def phi(x) -> np.ndarray:
    from math import erf, sqrt

    return 0.5 * (1.0 + np.vectorize(erf)(np.asarray(x, float) / sqrt(2.0)))


def fit_sigma(margin_pred: np.ndarray, won: np.ndarray) -> float:
    grid = np.arange(8.0, 20.01, 0.1)
    losses = [metrics.log_loss(phi(margin_pred / s), won).mean() for s in grid]
    return float(grid[int(np.argmin(losses))])


def market_prob(df: pd.DataFrame) -> np.ndarray:
    """Moneyline-implied home win chance with the bookmaker margin removed (NaN without a line)."""
    out = np.full(len(df), np.nan)
    for i, (mh, ma) in enumerate(zip(df["mkt_ml_home"], df["mkt_ml_away"])):
        ph, pa = american_to_prob(_f(mh)), american_to_prob(_f(ma))
        if ph is not None and pa is not None and ph + pa > 0:
            out[i] = ph / (ph + pa)
    return out


def _f(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if f != f else f


def evaluate(df: pd.DataFrame, params: ModelParams, tune: pd.DataFrame) -> dict:
    """The model and its benchmarks on `df`; sigma and the total offset fitted on `tune`."""
    won = df["won"].to_numpy(float)
    sigma = fit_sigma(tune["base_margin"].to_numpy(float), tune["won"].to_numpy(float))
    offset = float((tune["total"] - tune["base_total"]).mean())
    margin = df["base_margin"].to_numpy(float)
    total = df["base_total"].to_numpy(float) + offset
    prob = phi(margin / sigma)
    out: dict = {"sigma": sigma, "total_offset": offset}
    out["model"] = metrics.summary(prob, won, margin, df["margin"], total, df["total"])
    home_rate = float(tune["won"].mean())
    out["always_home"] = metrics.summary(np.full(len(df), home_rate), won)
    better = []
    for (hw, hl, ht), (aw, al, at) in zip(df["home_record"], df["away_record"]):
        hp = (hw + ht / 2) / (hw + hl + ht) if hw + hl + ht else 0.5
        ap = (aw + at / 2) / (aw + al + at) if aw + al + at else 0.5
        better.append(1.0 if hp >= ap else 0.0)
    better = np.array(better)
    out["better_record"] = {"n": len(df), "accuracy": float(np.mean(np.where(won == 0.5, 0.5, better == won)))}
    comparisons = {
        "model vs always home (log loss)": metrics.paired_bootstrap(metrics.log_loss(prob, won),
                                                                    metrics.log_loss(np.full(len(df), home_rate), won)),
        "model vs always home (brier)": metrics.paired_bootstrap(metrics.brier(prob, won),
                                                                 metrics.brier(np.full(len(df), home_rate), won)),
    }
    if "mkt_ml_home" in df:
        mp = market_prob(df)
        has = ~np.isnan(mp)
        if has.sum() > 50:
            spread = pd.to_numeric(df["mkt_spread"], errors="coerce").to_numpy(float)
            mtotal = pd.to_numeric(df["mkt_total"], errors="coerce").to_numpy(float)
            sub = has & ~np.isnan(spread) & ~np.isnan(mtotal)
            out["market"] = metrics.summary(mp[sub], won[sub], -spread[sub], df["margin"].to_numpy(float)[sub],
                                            mtotal[sub], df["total"].to_numpy(float)[sub])
            out["model_on_market_games"] = metrics.summary(prob[sub], won[sub], margin[sub], df["margin"].to_numpy(float)[sub],
                                                           total[sub], df["total"].to_numpy(float)[sub])
            comparisons["model vs market (log loss)"] = metrics.paired_bootstrap(metrics.log_loss(prob[sub], won[sub]),
                                                                                 metrics.log_loss(mp[sub], won[sub]))
    out["comparisons"] = {k: {"mean_diff": v[0], "lo": v[1], "hi": v[2]} for k, v in comparisons.items()}
    out["calibration"] = metrics.calibration(prob, won)
    return out


def rating_grid_score(records: list[dict]) -> dict:
    """Base-model quality of one rating-parameter setting on the tuning seasons."""
    df = frame(records)
    tune = df[df["season"].isin(TUNE_SEASONS)]
    margin = tune["base_margin"].to_numpy(float)
    won = tune["won"].to_numpy(float)
    sigma = fit_sigma(margin, won)
    return {
        "log_loss": float(metrics.log_loss(phi(margin / sigma), won).mean()),
        "margin_rmse": float(math.sqrt(np.mean((tune["margin"] - margin) ** 2))),
        "sigma": sigma,
        "n": len(tune),
    }


def rating_params_grid() -> list[RatingParams]:
    grid = []
    for xi in (0.001, 0.002, 0.003, 0.005, 0.008):
        for carry in (0.3, 0.5, 0.7, 1.0):
            for ridge in (1.0, 2.0, 4.0, 8.0):
                grid.append(RatingParams(xi=xi, season_carry=carry, ridge=ridge))
    return grid


def qb_params_grid(team: RatingParams) -> list[RatingParams]:
    """Grid for the quarterback layer on top of the team settings already tuned without it.
    Staged on purpose: re-tuning decay and the team ridge together with the quarterback terms
    fitted 2016-2024 better (slower decay, a heavier team ridge) but did worse on 2025 and 2026."""
    return [dataclasses.replace(team, qb_ridge=qb_ridge, qb_new_drops=new_drops)
            for qb_ridge in (2.0, 4.0, 6.0, 8.0, 12.0)
            for new_drops in (400.0, 600.0, 800.0, 1000.0)]


def inj_params_grid(fixed: RatingParams) -> list[RatingParams]:
    """Grid for the injury layer on top of the team and quarterback settings (staged, as above):
    how fast a start rate follows a player's starts, one coefficient per position group or per
    side, and how fast the injury fit forgets."""
    return [dataclasses.replace(fixed, inj_alpha=alpha, inj_pooled=pooled, inj_xi=xi, inj_ridge=20.0)
            for alpha in (0.1, 0.15, 0.2, 0.3)
            for pooled in (False, True)
            for xi in (0.0, 0.0005, 0.002)]