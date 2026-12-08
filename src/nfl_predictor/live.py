"""Forecasts for upcoming games from the replayed model state; the injury report and rosters for the site."""

from __future__ import annotations

import datetime as dt
import logging
import unicodedata
from dataclasses import dataclass

import pandas as pd

from nfl_predictor import config
from nfl_predictor.ingest import espn, parse
from nfl_predictor.model.engine import ReplayState, record_text
from nfl_predictor.model.predict import ModelParams, combine

log = logging.getLogger(__name__)


@dataclass
class Availability:
    injuries: dict[str, dict]  # athlete_id (or "name:<team>:<folded name>" when ESPN gives no id) -> injury row
    rosters: dict[str, list[dict]]  # team_id -> roster athletes

    def injury_for(self, team_id: str, athlete_id: str, name: str | None = None) -> dict | None:
        """The injury report entry for one player on one team: by ESPN id, else by name within
        the team. An entry filed under another team is stale (he was traded) and is ignored."""
        injury = self.injuries.get(str(athlete_id))
        if injury is None and name:
            injury = self.injuries.get(name_key(team_id, name))
        if injury and injury.get("team_id") not in (None, team_id):
            return None
        return injury


def name_key(team_id: str, name: str) -> str:
    folded = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return f"name:{team_id}:{' '.join(folded.replace('.', ' ').replace('-', ' ').split())}"


def load_availability(team_ids: set[str]) -> Availability:
    injuries = {}
    try:
        for row in parse.parse_injury_list(espn.injuries()):
            if row["athlete_id"]:
                injuries[row["athlete_id"]] = row
            elif row.get("name"):
                injuries[name_key(row["team_id"], row["name"])] = row
                log.info("injury entry without an id, matching by name: %s", row["name"])
    except Exception as exc:
        log.warning("injury list failed: %s", exc)
    rosters = {}
    for team_id in sorted(team_ids):
        try:
            rosters[team_id] = espn.roster(team_id).get("athletes", [])
        except Exception as exc:
            log.warning("roster %s failed: %s", team_id, exc)
    return Availability(injuries=injuries, rosters=rosters)


def forecast_upcoming(state: ReplayState, upcoming: pd.DataFrame, params: ModelParams) -> dict[str, dict]:
    """Forecast every game in `upcoming` (not started), in date order. Decays `state` forward."""
    out: dict[str, dict] = {}
    upcoming = upcoming.sort_values(["date", "tip_utc", "game_id"])
    for date_str, day_games in upcoming.groupby("date", sort=True):
        day = dt.date.fromisoformat(date_str)
        season = int(day_games["season"].iloc[0])
        if state.ratings.day is not None and day.toordinal() < state.ratings.day:
            continue  # never rewind the model
        ratings = state.ratings_on(day, season)
        for g in day_games.itertuples(index=False):
            base = ratings.predict(g.home_id, g.away_id, bool(g.neutral))
            result = combine(params, base)
            out[g.game_id] = _forecast_record(g, season, result, params, ratings, state)
    return out


def _forecast_record(g, season, result, params, ratings, state) -> dict:
    teams = {}
    for side, team_id in (("home", g.home_id), ("away", g.away_id)):
        r = ratings.team(team_id)
        teams[side] = {
            "team_id": team_id,
            "off": round(r.off, 2),
            "def": round(r.deff, 2),
            "net": round(r.net, 2),
            "record": record_text(*state.record_of(season, team_id)),
            "players": [],  # the quarterback/injury layer will list the players who move the line
        }
    return {
        "game_id": g.game_id,
        "date": g.date,
        "tip_utc": g.tip_utc,
        "season": season,
        "week": int(g.week) if g.week == g.week and g.week is not None else None,
        "home_id": g.home_id,
        "away_id": g.away_id,
        "p_home": round(result["p_home"], 4),
        "home_pts": round(result["home_pts"], 1),
        "away_pts": round(result["away_pts"], 1),
        "margin": round(result["margin"], 2),
        "total": round(result["total"], 1),
        "steps": [{"label": s["label"], "margin": round(s["margin"], 2)} for s in result["steps"]],
        "teams": teams,
        "model_version": params.version,
    }
