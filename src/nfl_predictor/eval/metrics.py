"""Scoring rules for win probabilities and point forecasts."""

from __future__ import annotations

import numpy as np

EPS = 1e-6


def brier(p: np.ndarray, won: np.ndarray) -> np.ndarray:
    return (np.asarray(p, float) - np.asarray(won, float)) ** 2


def log_loss(p: np.ndarray, won: np.ndarray) -> np.ndarray:
    p = np.clip(np.asarray(p, float), EPS, 1 - EPS)
    won = np.asarray(won, float)
    return -(won * np.log(p) + (1 - won) * np.log(1 - p))


def summary(p: np.ndarray, won: np.ndarray, margin_pred=None, margin=None, total_pred=None, total=None) -> dict:
    p, won = np.asarray(p, float), np.asarray(won, float)
    out = {
        "n": int(len(p)),
        # a tie (won = 0.5) counts as half right, whichever side was picked
        "accuracy": float(np.mean(np.where(won == 0.5, 0.5, (p > 0.5) == (won > 0.5)))) if len(p) else None,
        "brier": float(brier(p, won).mean()) if len(p) else None,
        "log_loss": float(log_loss(p, won).mean()) if len(p) else None,
    }
    if margin_pred is not None and margin is not None and len(p):
        out["margin_mae"] = float(np.mean(np.abs(np.asarray(margin_pred) - np.asarray(margin))))
    if total_pred is not None and total is not None and len(p):
        out["total_mae"] = float(np.mean(np.abs(np.asarray(total_pred) - np.asarray(total))))
    return out


def paired_bootstrap(better: np.ndarray, worse: np.ndarray, resamples: int = 4000, seed: int = 0):
    """Mean of (better - worse) per-game scores and its 95% bootstrap interval (from
    soccer-predictor's prediction/tuning.py). Negative = `better` really scores lower
    (better); an interval straddling 0 means the gap could be chance."""
    difference = np.asarray(better) - np.asarray(worse)
    rng = np.random.default_rng(seed)
    means = rng.choice(difference, size=(resamples, len(difference))).mean(axis=1)
    low, high = np.percentile(means, [2.5, 97.5])
    return float(difference.mean()), float(low), float(high)


def bootstrap_coefs(X: np.ndarray, y: np.ndarray, ridge: float = 0.0, resamples: int = 500, seed: int = 0):
    """Least-squares coefficients (no intercept) with 95% bootstrap intervals."""
    rng = np.random.default_rng(seed)
    X, y = np.asarray(X, float), np.asarray(y, float)
    k = X.shape[1]

    def fit(Xs, ys):
        return np.linalg.solve(Xs.T @ Xs + ridge * np.eye(k), Xs.T @ ys)

    coef = fit(X, y)
    draws = np.empty((resamples, k))
    n = len(y)
    for i in range(resamples):
        idx = rng.integers(0, n, n)
        draws[i] = fit(X[idx], y[idx])
    low, high = np.percentile(draws, [2.5, 97.5], axis=0)
    return coef, low, high


def calibration(p: np.ndarray, won: np.ndarray, bins: int = 10) -> list[dict]:
    p, won = np.asarray(p, float), np.asarray(won, float)
    # Fold to the favourite's view so both halves of the scale share bins.
    fav_p = np.where(p >= 0.5, p, 1 - p)
    fav_won = np.where(p >= 0.5, won, 1 - won)
    edges = np.linspace(0.5, 1.0, bins // 2 + 1)
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        mask = (fav_p >= lo) & (fav_p < hi if hi < 1.0 else fav_p <= hi)
        if mask.sum():
            out.append({"lo": float(lo), "hi": float(hi), "n": int(mask.sum()),
                        "predicted": float(fav_p[mask].mean()), "actual": float(fav_won[mask].mean())})
    return out
