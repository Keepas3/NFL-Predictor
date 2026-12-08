"""Walk-forward backtest of the model; optionally writes sigma and the total offset.

    uv run python scripts/backtest.py                 # report only
    uv run python scripts/backtest.py --write-params  # also update config/params.json

Seasons (the year each starts): 2015 warm-up only; 2016-2024 fit sigma and the total
offset; 2025 is the untouched holdout every number in the summary comes from. Rating
parameters (decay, season carry, ridge, quarterback settings) come from scripts/tune.py.

Writes reports/backtest.json (everything) and config/backtest_summary.json (the
headline numbers the website's Methodology page shows).
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import json
import sys
import time

from nfl_predictor import config, store
from nfl_predictor.eval import backtest
from nfl_predictor.model.engine import replay
from nfl_predictor.model.predict import ModelParams


def main() -> None:
    write = "--write-params" in sys.argv
    started = time.time()
    params = ModelParams.load()
    games = store.load_games()
    _, records = replay(games, params.rating)
    df = backtest.frame(records, games)
    tune = df[df["season"].isin(backtest.TUNE_SEASONS)]
    hold = df[df["season"] == backtest.HOLDOUT_SEASON]
    result = backtest.evaluate(hold, params, tune)
    # The same model with layers taken off, to show what each adds.
    ablations = {}
    if params.rating.inj_layer:
        ablations["model_without_injuries"] = {"inj_alpha": 0.0}
    if params.rating.qb_layer:
        ablations["model_without_qbs"] = {"inj_alpha": 0.0, "qb_ridge": 0.0}
    for name, change in ablations.items():
        plain = dataclasses.replace(params, rating=dataclasses.replace(params.rating, **change))
        _, plain_records = replay(games, plain.rating)
        pdf = backtest.frame(plain_records, games)
        ablations[name] = backtest.evaluate(pdf[pdf["season"] == backtest.HOLDOUT_SEASON], plain,
                                            pdf[pdf["season"].isin(backtest.TUNE_SEASONS)])["model"]
    result = {"model": result["model"], **ablations, **{k: v for k, v in result.items() if k != "model"}}
    current = df[df["season"] > backtest.HOLDOUT_SEASON]
    result_current = backtest.evaluate(current, params, tune) if len(current) > 50 else None

    report = {
        "generated": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "games": {"tune": len(tune), "holdout": len(hold), "current": len(current)},
        "holdout": result,
        "current_season_so_far": result_current,
        "rating_params": dataclasses.asdict(params.rating),
    }
    (config.ROOT / "reports").mkdir(exist_ok=True)
    (config.ROOT / "reports" / "backtest.json").write_text(json.dumps(report, indent=1, default=str), encoding="utf-8")
    _print(report)

    if write:
        raw = json.loads((config.CONFIG_DIR / "params.json").read_text(encoding="utf-8"))
        rating = {**raw.get("rating", {}), "sigma": round(result["sigma"], 2), "total_offset": round(result["total_offset"], 2)}
        raw["rating"] = rating
        raw["version"] = dt.date.today().isoformat()
        (config.CONFIG_DIR / "params.json").write_text(json.dumps(raw, indent=1) + "\n", encoding="utf-8")
        keep = ("accuracy", "brier", "log_loss", "margin_mae", "total_mae", "n")
        summary = {
            "holdout_season": config.season_label(backtest.HOLDOUT_SEASON),
            "tune_seasons": [config.season_label(s) for s in backtest.TUNE_SEASONS],
            "games": len(hold),
            "variants": {k: {m: v.get(m) for m in keep}
                         for k, v in result.items()
                         if isinstance(v, dict) and "accuracy" in v and k != "better_record"},
            "better_record_accuracy": result["better_record"]["accuracy"],
            "comparisons": result["comparisons"],
            "sigma": result["sigma"],
            "caveat": _caveat(params),
        }
        (config.CONFIG_DIR / "backtest_summary.json").write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
        print("wrote config/params.json and config/backtest_summary.json")
    print(f"done in {time.time() - started:.0f}s")


def _caveat(params: ModelParams) -> str:
    if not params.rating.qb_layer:
        return "The market line is the one ESPN shows for each game (close to kickoff), so it already knows the starting quarterbacks."
    known = ("each game's actual starting quarterback and inactive list, both normally known before kickoff; live forecasts "
             "take them from the injury report until then" if params.rating.inj_layer else
             "each game's actual starting quarterback, which is normally known before kickoff; live forecasts guess it from "
             "the injury report until then")
    return (f"The backtest gives the model {known}. The quarterback settings were tuned on top of the team settings after a "
            "version tuned together with them did no better on this season, so for them this season is a little less untouched. "
            "The market line is the one ESPN shows for each game, close to kickoff.")


def _print(report: dict) -> None:
    print(f"games: {report['games']}")
    for label in ("holdout", "current_season_so_far"):
        res = report.get(label)
        if not res:
            continue
        print(f"== {label} ==  sigma={res['sigma']:.2f}  total_offset={res['total_offset']:.2f}")
        for name, m in res.items():
            if isinstance(m, dict) and "accuracy" in m:
                extras = "  ".join(f"{k}={m[k]:.4f}" for k in ("brier", "log_loss", "margin_mae", "total_mae") if m.get(k) is not None)
                print(f"  {name:22s} n={m['n']:5d} acc={m['accuracy']:.3f}  {extras}")
        for name, c in res["comparisons"].items():
            print(f"  {name:34s} {c['mean_diff']:+.5f} [{c['lo']:+.5f}, {c['hi']:+.5f}]")


if __name__ == "__main__":
    main()
