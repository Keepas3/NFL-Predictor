"""Bring the state files up to date from ESPN: scoreboards, then box scores of finished games."""

from __future__ import annotations

import datetime as dt
import logging
import os
from collections import defaultdict
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from nfl_predictor import config, store
from nfl_predictor.ingest import espn, parse

log = logging.getLogger(__name__)
WORKERS = int(os.environ.get("ESPN_WORKERS", 8))  # requests in flight; the rate limiter still caps the total


def _week_ttl(week: dict, today: dt.date) -> float | None:
    start, end = dt.date.fromisoformat(week["start"]), dt.date.fromisoformat(week["end"])
    if end < today - dt.timedelta(days=2):
        return espn.FOREVER  # long finished
    if start <= today + dt.timedelta(days=1):
        return 90  # this week: live or about to be
    return 6 * 3600  # later weeks: kickoff times move (flexed games), matchups don't


def season_weeks(season: int, today: dt.date) -> list[dict]:
    """The weeks of a season (regular season, then postseason), each with its ET dates."""
    ttl = espn.FOREVER if season < config.season_of(today) else 86400
    return parse.parse_calendar(espn.scoreboard_week(season, 2, 1, ttl_seconds=ttl))


def sync_weeks(games: pd.DataFrame, season: int, weeks: Iterable[dict], today: dt.date | None = None) -> pd.DataFrame:
    """Fetch these weeks' scoreboards (one request each) and merge the games into `games`."""
    today = today or config.today_et()
    weeks = list(weeks)

    def fetch(week: dict) -> list[dict]:
        try:
            data = espn.scoreboard_week(season, week["season_type"], week["week"], _week_ttl(week, today))
            return parse.parse_scoreboard(data)
        except Exception as exc:  # one bad week must not stop the rest
            log.warning("scoreboard %s %s/%s failed: %s", season, week["season_type"], week["week"], exc)
            return []

    with ThreadPoolExecutor(WORKERS) as pool:
        results = list(pool.map(fetch, weeks))
    rows = [r for week_rows in results for r in week_rows if int(r["season"] or season) == season]
    return store.upsert_games(games, rows)


def sync_season(games: pd.DataFrame, season: int, today: dt.date | None = None) -> pd.DataFrame:
    """Every game of a season, played or scheduled."""
    today = today or config.today_et()
    return sync_weeks(games, season, season_weeks(season, today), today)


def _pregame_with_line(game_id: str, summary: dict) -> dict:
    """parse_pregame, with the line from ESPN's odds feed when the summary has none."""
    pre = parse.parse_pregame(summary)
    if pre.get("market_spread_home") is None and pre.get("market_total") is None:
        try:
            pre.update(parse.first_line(espn.odds(game_id).get("items", [])))
        except Exception as exc:
            log.warning("odds %s failed: %s", game_id, exc)
    return pre


def fill_missing_lines(games: pd.DataFrame) -> int:
    """Betting lines for finished games stored without one (from the summary, else the odds feed).
    Updates `games` in place; returns how many got a line."""
    todo = games[(games["state"] == "post") & games["completed"] & games["mkt_spread"].isna() & games["mkt_total"].isna()]
    filled = 0
    for game_id in todo["game_id"]:
        try:
            pre = _pregame_with_line(game_id, espn.summary(game_id, ttl_seconds=espn.SUMMARY_TTL["post"]))
        except Exception as exc:
            log.warning("summary %s failed: %s", game_id, exc)
            continue
        if pre.get("market_spread_home") is None and pre.get("market_total") is None:
            continue
        index = games.index[games["game_id"] == game_id]
        for column, key in store.MARKET_COLUMNS:
            games.loc[index, column] = pre.get(key)
        filled += 1
    return filled


def fetch_missing_boxes(games: pd.DataFrame, seasons: Iterable[int] | None = None, limit: int | None = None,
                        since: dt.date | None = None) -> int:
    """Download box scores for finished games that don't have one yet, updating `games`
    in place and appending to box/{season}.csv. Returns the number of games filled.
    `since` skips older games: a few historical games never get a box score from ESPN,
    and the tick shouldn't ask for them again on every run."""
    todo = games[(games["state"] == "post") & games["completed"] & ~games["has_box"]]
    if since is not None:
        todo = todo[todo["date"] >= since.isoformat()]
    if seasons is not None:
        todo = todo[todo["season"].astype(int).isin(list(seasons))]
    todo = todo.sort_values("date")
    if limit is not None:
        todo = todo.head(limit)
    if todo.empty:
        return 0

    def fetch(row) -> tuple[str, dict | None]:
        try:
            return row.game_id, espn.summary(row.game_id, ttl_seconds=espn.SUMMARY_TTL["post"])
        except Exception as exc:
            log.warning("summary %s failed: %s", row.game_id, exc)
            return row.game_id, None

    by_season: dict[int, list[dict]] = defaultdict(list)
    filled = 0
    rows = list(todo.itertuples(index=False))
    with ThreadPoolExecutor(WORKERS) as pool:
        for (game_id, summary), row in zip(pool.map(fetch, rows), rows):
            if not summary:
                continue
            teams = parse.parse_team_box(summary)
            players = parse.parse_player_box(summary, game_id, row.date)
            home, away = teams.get(str(row.home_id)), teams.get(str(row.away_id))
            if not home or not away or not players:
                log.warning("summary %s has no box score yet", game_id)
                continue
            store.set_team_box(games, game_id, home, away, _pregame_with_line(game_id, summary))
            by_season[int(row.season)].extend(players)
            filled += 1
    for season, season_rows in by_season.items():
        store.append_box(season, season_rows)
    return filled


def sync_past_standings(seasons: Iterable[int]) -> dict[int, list[dict]]:
    """Final standings of finished seasons: stored after the first fetch, so ESPN is asked once per season."""
    out = {}
    for season in seasons:
        stored = store.load_past_standings(season)
        if stored is None:
            try:
                stored = parse.parse_standings(espn.standings(ttl_seconds=None, season=season))
            except Exception as exc:  # a missing table must not stop the tick
                log.warning("standings for %s failed: %s", season, exc)
                continue
            if sum(len(d["teams"]) for c in stored for d in c["divisions"]) != 32:
                log.warning("standings for %s look incomplete; not stored", season)
                continue
            store.save_past_standings(season, stored)
        out[season] = stored
    return out
