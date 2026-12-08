"""One-off history download: every game of the given seasons, with box scores.

    uv run python scripts/backfill.py              # 2015 through today
    uv run python scripts/backfill.py 2024 2025    # just those seasons (the year each season starts)
    uv run python scripts/backfill.py --no-box     # scores only (enough for the ratings)
    uv run python scripts/backfill.py --lineups-only   # just the starting lineups of stored games

About 23 scoreboard weeks and 285 box scores per season; for 2015 to today roughly
3,300 requests, at 90 a minute about 40 minutes; starting lineups are two more requests
a game (about 6,500, 70 minutes). Safe to stop and rerun: finished weeks
and box scores are cached in cache/ and already-stored games are skipped. Writes into STATE_DIR.
Finally fills each finished game's betting line (summary, else ESPN's odds feed).
"""

from __future__ import annotations

import datetime as dt
import logging
import sys
import time

from nfl_predictor import config, store
from nfl_predictor.ingest import sync


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    with_box = "--no-box" not in sys.argv
    lineups_only = "--lineups-only" in sys.argv
    today = config.today_et()
    seasons = [int(a) for a in args] or list(range(config.FIRST_SEASON, config.season_of(today) + 1))
    games = store.load_games()
    if lineups_only:
        for season in seasons:
            _lineups(games, season)
        return
    for season in seasons:
        started = time.time()
        weeks = [w for w in sync.season_weeks(season, today) if dt.date.fromisoformat(w["start"]) <= today]
        logging.info("season %s: %d weeks", season, len(weeks))
        games = sync.sync_weeks(games, season, weeks, today)
        store.save_games(games)
        if with_box:
            # Box scores in chunks, saving as we go so an interrupted run keeps its progress.
            total = 0
            while filled := sync.fetch_missing_boxes(games, seasons=[season], limit=100):
                total += filled
                store.save_games(games)
                logging.info("season %s: %d box scores so far", season, total)
            _lineups(games, season)
        logging.info("season %s done in %.0fs", season, time.time() - started)
    if with_box:
        # Lines for games stored without one; for most of 2023-2025 they come from ESPN's odds feed.
        filled = sync.fill_missing_lines(games)
        store.save_games(games)
        logging.info("betting lines filled for %d games", filled)


def _lineups(games, season: int) -> None:
    # One pass per season: game rosters are cached as they arrive, so a rerun after an
    # interruption is quick, and games ESPN lists no starters for don't stall a chunked loop.
    filled = sync.fetch_missing_lineups(games, seasons=[season])
    logging.info("season %s: %d starting lineups", season, filled)


if __name__ == "__main__":
    main()
