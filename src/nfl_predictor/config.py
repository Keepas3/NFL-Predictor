"""Paths, team table and tuned parameters.

Everything the pipeline reads or writes lives under four folders, each overridable
by an environment variable so GitHub Actions (and tests) can point them elsewhere:

- STATE_DIR: the `data` branch, checked out as a worktree. Append-only text files
  (games, box scores, injury snapshots, locked predictions). The record of truth.
- CACHE_DIR: raw/slimmed ESPN responses. Disposable; speeds up local backfills.
- SITE_DATA_DIR: JSON the website reads. Regenerated on every export.
- CONFIG_DIR: hand-written tables (teams/stadiums) and tuned model parameters.
"""

from __future__ import annotations

import datetime as dt
import json
import os
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = ROOT / "config"
STATE_DIR = Path(os.environ.get("NFL_STATE_DIR", ROOT / "state"))
CACHE_DIR = Path(os.environ.get("NFL_CACHE_DIR", ROOT / "cache"))
SITE_DATA_DIR = Path(os.environ.get("NFL_SITE_DATA_DIR", ROOT / "web" / "public" / "data"))

# Games are filed under their US Eastern kickoff date, as ESPN and the NFL do.
ET = ZoneInfo("America/New_York")

# ESPN season year = the calendar year the season starts in (the 2026 season ends with
# the Super Bowl in February 2027). History starts in 2015 (about 2,900 games).
FIRST_SEASON = 2015


def season_label(season: int) -> str:
    return str(season)


def season_of(day: dt.date) -> int:
    """The NFL season a date belongs to: January and February games close the previous year's season."""
    return day.year if day.month >= 3 else day.year - 1


def today_et(now: dt.datetime | None = None) -> dt.date:
    now = now or dt.datetime.now(dt.UTC)
    return now.astimezone(ET).date()


@dataclass(frozen=True)
class Team:
    id: str
    abbr: str
    name: str
    short_name: str
    location: str
    color: str | None
    alt_color: str | None
    conference: str
    division: str
    lat: float
    lon: float
    altitude_m: float
    tz: str
    roof: str  # "open", "dome" or "retractable"


@dataclass(frozen=True)
class Place:
    lat: float
    lon: float
    altitude_m: float
    tz: str


@cache
def _teams_doc() -> dict:
    return json.loads((CONFIG_DIR / "teams.json").read_text(encoding="utf-8"))


@cache
def teams() -> dict[str, Team]:
    """The 32 franchises keyed by ESPN team id (a string, as ESPN sends it)."""
    return {t["id"]: Team(**t) for t in _teams_doc()["teams"]}


@cache
def team_by_abbr() -> dict[str, Team]:
    return {t.abbr: t for t in teams().values()}


@cache
def neutral_cities() -> dict[str, Place]:
    return {name: Place(**p) for name, p in _teams_doc()["neutral_cities"].items()}


def is_franchise(team_id: str | int | None) -> bool:
    """False for Pro Bowl teams, TBD playoff slots and anything else that isn't one of the 32."""
    return team_id is not None and str(team_id) in teams()


@cache
def params() -> dict:
    """Tuned model parameters (written by scripts/tune.py, reviewed by hand)."""
    return json.loads((CONFIG_DIR / "params.json").read_text(encoding="utf-8"))
