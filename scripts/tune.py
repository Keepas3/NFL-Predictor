"""Grid-search the rating parameters on the tuning seasons.

    uv run python scripts/tune.py                 # decay, season carry, ridge (no quarterbacks)
    uv run python scripts/tune.py --qb            # quarterback settings on top of those in config
    uv run python scripts/tune.py --qb --write    # put the best into config/params.json

Tuning is staged: first the team settings without quarterbacks, then the quarterback layer
with those fixed (see backtest.qb_params_grid for why).

Scores the model (ratings + home field) by log loss with sigma fitted per setting,
on the 2016-2024 seasons. The 2025 holdout is never looked at here.
Then run scripts/backtest.py --write-params to fit sigma and the total offset.
"""

from __future__ import annotations

import dataclasses
import json
import sys
import time

from nfl_predictor import config, store
from nfl_predictor.eval import backtest
from nfl_predictor.model import quarterbacks
from nfl_predictor.model.engine import replay
from nfl_predictor.model.predict import ModelParams

TEAM_KEYS = ("xi", "season_carry", "ridge")
QB_KEYS = ("qb_ridge", "qb_new_drops")


def main() -> None:
    use_qb = "--qb" in sys.argv
    games = store.load_games()
    qb = quarterbacks.build(store.load_box(), games) if use_qb else None
    grid = backtest.qb_params_grid(ModelParams.load().rating) if use_qb else backtest.rating_params_grid()
    rows = []
    started = time.time()
    for params in grid:
        _, records = replay(games, params, qb=qb)
        score = backtest.rating_grid_score(records)
        rows.append((score["log_loss"], params, score))
        qb_part = f" qb_ridge={params.qb_ridge:<4} new_drops={params.qb_new_drops:<5}" if use_qb else ""
        print(f"xi={params.xi:<7} carry={params.season_carry:<4} ridge={params.ridge:<5}{qb_part} "
              f"log_loss={score['log_loss']:.5f} margin_rmse={score['margin_rmse']:.3f} sigma={score['sigma']:.2f}", flush=True)
    rows.sort(key=lambda r: r[0])
    best = rows[0][1]
    print(f"\nbest: {best}  ({time.time() - started:.0f}s)")
    if "--write" in sys.argv:
        path = config.CONFIG_DIR / "params.json"
        raw = json.loads(path.read_text(encoding="utf-8"))
        rating = raw.get("rating", {})
        keys = QB_KEYS if use_qb else TEAM_KEYS
        rating.update({k: v for k, v in dataclasses.asdict(best).items() if k in keys})
        raw["rating"] = rating
        path.write_text(json.dumps(raw, indent=1) + "\n", encoding="utf-8")
        print("wrote", path)


if __name__ == "__main__":
    main()
