"""Grade locked forecasts against final scores, next to the benchmarks captured at lock time."""

from __future__ import annotations

import numpy as np
import pandas as pd

from nfl_predictor.eval import metrics

HOME_BASELINE_P = 0.55  # rough NFL home win rate in recent seasons, for the "always home" benchmark


def american_to_prob(ml: float | None) -> float | None:
    if ml is None or ml != ml or ml == 0:
        return None
    return 100 / (ml + 100) if ml > 0 else -ml / (-ml + 100)


def market_home_prob(bench: dict) -> float | None:
    """Moneyline-implied home win chance with the bookmaker margin removed."""
    ph, pa = american_to_prob(bench.get("ml_home")), american_to_prob(bench.get("ml_away"))
    if ph is None or pa is None or ph + pa <= 0:
        return None
    return ph / (ph + pa)


def graded_rows(predictions: list[dict], games: pd.DataFrame) -> pd.DataFrame:
    """One row per finished game with a lock: the final lock if there is one, else the early one."""
    final = games[(games["state"] == "post") & games["completed"]].set_index("game_id")
    by_game: dict[str, dict] = {}
    for p in predictions:
        current = by_game.get(p["game_id"])
        if current is None or (p["basis"] == "final" and current["basis"] != "final"):
            by_game[p["game_id"]] = p
    rows = []
    for game_id, p in by_game.items():
        if game_id not in final.index:
            continue
        g = final.loc[game_id]
        hp, ap = float(g["home_pts"]), float(g["away_pts"])
        bench = p.get("benchmarks") or {}
        spread = bench.get("market_spread_home")
        rows.append(
            {
                "game_id": game_id,
                "date": p["date"],
                "basis": p["basis"],
                "locked_at": p["locked_at"],
                "tip_utc": p["tip_utc"],
                "home_id": p["home_id"],
                "away_id": p["away_id"],
                "p_home": p["p_home"],
                "pred_home_pts": p["home_pts"],
                "pred_away_pts": p["away_pts"],
                "pred_margin": p["margin"],
                "pred_total": p["total"],
                "home_pts": hp,
                "away_pts": ap,
                "margin": hp - ap,
                "total": hp + ap,
                "won": 1.0 if hp > ap else (0.5 if hp == ap else 0.0),
                "tie": hp == ap,
                "correct": (p["p_home"] > 0.5) == (hp > ap) if hp != ap else None,
                "fpi_home": bench.get("fpi_home"),
                "market_p_home": market_home_prob(bench),
                # ESPN's spread is the home line: -3.5 means home favoured by 3.5.
                "market_margin": -spread if spread is not None else None,
                "market_total": bench.get("market_total"),
            }
        )
    return pd.DataFrame(rows).sort_values(["date", "tip_utc"]) if rows else pd.DataFrame()


def summarize(graded: pd.DataFrame, predictions: list[dict]) -> dict:
    if graded.empty:
        return {"n": 0}
    won = graded["won"].to_numpy(float)
    out: dict = {
        "n": len(graded),
        "final_locks": int((graded["basis"] == "final").sum()),
        "missed_final_locks": int((graded["basis"] != "final").sum()),
        "model": metrics.summary(graded["p_home"], won, graded["pred_margin"], graded["margin"], graded["pred_total"], graded["total"]),
        "always_home": metrics.summary(np.full(len(graded), HOME_BASELINE_P), won),
    }
    comparisons = {}
    for name, column, margin_col, total_col in (
        ("espn_fpi", "fpi_home", None, None),
        ("market", "market_p_home", "market_margin", "market_total"),
    ):
        subset = graded[graded[column].notna()]
        if subset.empty:
            continue
        w = subset["won"].to_numpy(float)
        bench = metrics.summary(
            subset[column].astype(float), w,
            subset[margin_col].astype(float) if margin_col and subset[margin_col].notna().all() else None,
            subset["margin"] if margin_col and subset[margin_col].notna().all() else None,
            subset[total_col].astype(float) if total_col and subset[total_col].notna().all() else None,
            subset["total"] if total_col and subset[total_col].notna().all() else None,
        )
        ours = metrics.summary(subset["p_home"], w, subset["pred_margin"], subset["margin"], subset["pred_total"], subset["total"])
        comparisons[name] = {"benchmark": bench, "model": ours}
    out["head_to_head"] = comparisons
    out["calibration"] = metrics.calibration(graded["p_home"], won)
    weekly = graded.assign(week=pd.to_datetime(graded["date"]).dt.to_period("W-SUN").astype(str))
    out["weekly"] = [
        {"week": week, "n": len(g), "accuracy": metrics.summary(g["p_home"], g["won"])["accuracy"],
         "brier": float(metrics.brier(g["p_home"], g["won"]).mean())}
        for week, g in weekly.groupby("week")
    ]
    return out
