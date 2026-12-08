"""The state files on the `data` branch (config.STATE_DIR). Plain text, append-mostly.

- games.csv: one row per game (scheduled, live or final) with team box totals once final.
- box/{season}.csv: one row per player per finished game (everyone in a box-score group).
- lineups/{season}.csv: each team's starters in each finished game (ESPN's game rosters).
- actives/{season}.csv: who dressed for each team in each finished game, and who was listed but
  didn't (the inactive and reserve lists), one row per team-game (ids space-separated).
- snapshots.jsonl: what we saw before each lock (injury statuses, ESPN FPI, market line).
- predictions.jsonl: locked forecasts. Append-only: a line is never rewritten.
- state.json: what the next tick needs to decide quickly whether anything is due.

Text instead of SQLite so that git diffs stay small and readable, and nothing has to
be merged as a binary blob.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from pathlib import Path

import pandas as pd

from nfl_predictor import config
from nfl_predictor.ingest.parse import PLAYER_STATS, TEAM_STATS

GAME_COLUMNS = [
    "game_id", "season", "season_type", "week", "date", "tip_utc", "state", "completed", "status_detail",
    "home_id", "away_id", "home_pts", "away_pts", "periods", "neutral", "venue", "venue_city", "indoor", "note",
    *[f"h_{s}" for s in TEAM_STATS], *[f"a_{s}" for s in TEAM_STATS], "has_box",
    # the betting line ESPN shows with the box score (close to kickoff): a backtest benchmark
    "mkt_spread", "mkt_total", "mkt_ml_home", "mkt_ml_away",
]
BOX_COLUMNS = ["game_id", "date", "team_id", "athlete_id", "name", "pos", *PLAYER_STATS]
LINEUP_COLUMNS = ["game_id", "date", "team_id", "athlete_id", "name", "pos"]
ACTIVE_COLUMNS = ["game_id", "date", "team_id", "active_ids", "inactive_ids"]
_ID_COLUMNS = {"game_id": str, "home_id": str, "away_id": str, "team_id": str, "athlete_id": str}


def state_dir() -> Path:
    return config.STATE_DIR


def _read_csv(path: Path, columns: list[str]) -> pd.DataFrame:
    if not path.exists():
        return pd.DataFrame(columns=columns)
    df = pd.read_csv(path, dtype={c: t for c, t in _ID_COLUMNS.items() if c in columns})
    for column in columns:
        if column not in df.columns:
            df[column] = None
    return df[columns]


def _write_csv(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    df.to_csv(tmp, index=False, lineterminator="\n")
    tmp.replace(path)


# --- games -----------------------------------------------------------------------------


def load_games() -> pd.DataFrame:
    df = _read_csv(state_dir() / "games.csv", GAME_COLUMNS)
    for column in ("completed", "neutral", "has_box"):
        df[column] = df[column].map(_to_bool)
    return df


def _to_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"true", "1", "yes"}


def save_games(df: pd.DataFrame) -> None:
    df = df.sort_values(["date", "tip_utc", "game_id"], na_position="last")
    _write_csv(df[GAME_COLUMNS], state_dir() / "games.csv")


def upsert_games(games: pd.DataFrame, rows: Iterable[dict]) -> pd.DataFrame:
    """Merge scoreboard rows into `games`, keeping box totals already stored for a game."""
    rows = list(rows)
    if not rows:
        return games
    new = pd.DataFrame(rows)
    keep = [c for c in GAME_COLUMNS if c.startswith(("h_", "a_", "mkt_")) or c == "has_box"]
    if len(games):
        old = games.set_index("game_id")[keep]
        new = new.join(old, on="game_id")
    for column in GAME_COLUMNS:
        if column not in new.columns:
            new[column] = None
    new["has_box"] = new["has_box"].map(_to_bool)
    # A game can move date (postponement): the newest scoreboard row wins.
    rest = games[~games["game_id"].isin(new["game_id"])] if len(games) else games
    frames = [f for f in (rest, new[GAME_COLUMNS]) if len(f)]
    merged = pd.concat(frames, ignore_index=True) if frames else new[GAME_COLUMNS]
    return merged


MARKET_COLUMNS = (("mkt_spread", "market_spread_home"), ("mkt_total", "market_total"),
                  ("mkt_ml_home", "ml_home"), ("mkt_ml_away", "ml_away"))


def set_team_box(games: pd.DataFrame, game_id: str, home: dict, away: dict, market: dict | None = None) -> None:
    index = games.index[games["game_id"] == game_id]
    market = market or {}
    for column, key in MARKET_COLUMNS:
        games.loc[index, column] = market.get(key)
    for stat in TEAM_STATS:
        games.loc[index, f"h_{stat}"] = home.get(stat)
        games.loc[index, f"a_{stat}"] = away.get(stat)
    games.loc[index, "has_box"] = True


# --- box scores ------------------------------------------------------------------------


def box_path(season: int) -> Path:
    return state_dir() / "box" / f"{season}.csv"


def load_box(seasons: Iterable[int] | None = None) -> pd.DataFrame:
    folder = state_dir() / "box"
    if seasons is None:
        paths = sorted(folder.glob("*.csv")) if folder.exists() else []
    else:
        paths = [box_path(s) for s in seasons]
    frames = [_read_csv(p, BOX_COLUMNS) for p in paths if p.exists()]
    frames = [f for f in frames if len(f)]
    if not frames:
        return pd.DataFrame(columns=BOX_COLUMNS)
    return pd.concat(frames, ignore_index=True)


def append_box(season: int, rows: list[dict]) -> None:
    if not rows:
        return
    path = box_path(season)
    existing = _read_csv(path, BOX_COLUMNS)
    game_ids = {r["game_id"] for r in rows}
    existing = existing[~existing["game_id"].isin(game_ids)]
    new = pd.DataFrame(rows)[BOX_COLUMNS]
    frames = [f for f in (existing, new) if len(f)]
    combined = pd.concat(frames, ignore_index=True)
    combined = combined.sort_values(["date", "game_id", "team_id", "athlete_id"], kind="stable")
    _write_csv(combined, path)


# --- starting lineups -------------------------------------------------------------------


def lineup_path(season: int) -> Path:
    return state_dir() / "lineups" / f"{season}.csv"


def load_lineups(seasons: Iterable[int] | None = None) -> pd.DataFrame:
    folder = state_dir() / "lineups"
    if seasons is None:
        paths = sorted(folder.glob("*.csv")) if folder.exists() else []
    else:
        paths = [lineup_path(s) for s in seasons]
    frames = [_read_csv(p, LINEUP_COLUMNS) for p in paths if p.exists()]
    frames = [f for f in frames if len(f)]
    if not frames:
        return pd.DataFrame(columns=LINEUP_COLUMNS)
    return pd.concat(frames, ignore_index=True)


def append_lineups(season: int, rows: list[dict]) -> None:
    if not rows:
        return
    path = lineup_path(season)
    existing = _read_csv(path, LINEUP_COLUMNS)
    keys = {(r["game_id"], r["team_id"]) for r in rows}
    if len(existing):
        existing = existing[[k not in keys for k in zip(existing["game_id"], existing["team_id"])]]
    new = pd.DataFrame(rows)[LINEUP_COLUMNS]
    frames = [f for f in (existing, new) if len(f)]
    combined = pd.concat(frames, ignore_index=True)
    combined = combined.sort_values(["date", "game_id", "team_id", "pos", "athlete_id"], kind="stable")
    _write_csv(combined, path)


def actives_path(season: int) -> Path:
    return state_dir() / "actives" / f"{season}.csv"


def load_actives(seasons: Iterable[int] | None = None) -> pd.DataFrame:
    folder = state_dir() / "actives"
    if seasons is None:
        paths = sorted(folder.glob("*.csv")) if folder.exists() else []
    else:
        paths = [actives_path(s) for s in seasons]
    frames = [_read_csv(p, ACTIVE_COLUMNS) for p in paths if p.exists()]
    frames = [f for f in frames if len(f)]
    if not frames:
        return pd.DataFrame(columns=ACTIVE_COLUMNS)
    return pd.concat(frames, ignore_index=True)


def append_actives(season: int, rows: list[dict]) -> None:
    if not rows:
        return
    path = actives_path(season)
    existing = _read_csv(path, ACTIVE_COLUMNS)
    keys = {(r["game_id"], r["team_id"]) for r in rows}
    if len(existing):
        existing = existing[[k not in keys for k in zip(existing["game_id"], existing["team_id"])]]
    new = pd.DataFrame(rows)[ACTIVE_COLUMNS]
    frames = [f for f in (existing, new) if len(f)]
    combined = pd.concat(frames, ignore_index=True).sort_values(["date", "game_id", "team_id"], kind="stable")
    _write_csv(combined, path)


# --- json lines / state ----------------------------------------------------------------


def read_jsonl(name: str) -> list[dict]:
    path = state_dir() / name
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            out.append(json.loads(line))
    return out


def append_jsonl(name: str, records: Iterable[dict]) -> int:
    records = list(records)
    if not records:
        return 0
    path = state_dir() / name
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8", newline="\n") as handle:
        for record in records:
            handle.write(json.dumps(record, separators=(",", ":"), sort_keys=True) + "\n")
    return len(records)


# --- past seasons' final standings (fetched once; they never change) ---------------------


def standings_path(season: int) -> Path:
    return state_dir() / "standings" / f"{season}.json"


def load_past_standings(season: int) -> list[dict] | None:
    path = standings_path(season)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def save_past_standings(season: int, conferences: list[dict]) -> None:
    path = standings_path(season)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(conferences, indent=1) + "\n", encoding="utf-8", newline="\n")


def read_state() -> dict:
    path = state_dir() / "state.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def write_state(state: dict) -> None:
    path = state_dir() / "state.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
