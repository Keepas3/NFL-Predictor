"""Forecasts for upcoming games from the replayed model state; the injury report and rosters for the site."""

from __future__ import annotations

import datetime as dt
import logging
import unicodedata
from dataclasses import dataclass

import pandas as pd

from nfl_predictor import config
from nfl_predictor.ingest import espn, parse
from nfl_predictor.model import quarterbacks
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


def forecast_upcoming(state: ReplayState, upcoming: pd.DataFrame, params: ModelParams,
                      availability: Availability | None = None) -> dict[str, dict]:
    """Forecast every game in `upcoming` (not started), in date order. Decays `state` forward.
    With the quarterback layer on, each team's expected starter comes from `availability`
    (the injury report and rosters): its last main quarterback unless he's ruled out."""
    out: dict[str, dict] = {}
    upcoming = upcoming.sort_values(["date", "tip_utc", "game_id"])
    for date_str, day_games in upcoming.groupby("date", sort=True):
        day = dt.date.fromisoformat(date_str)
        season = int(day_games["season"].iloc[0])
        if state.ratings.day is not None and day.toordinal() < state.ratings.day:
            continue  # never rewind the model
        ratings = state.ratings_on(day, season)
        for g in day_games.itertuples(index=False):
            qbs = {side: _starter(ratings, state, team_id, availability, season)
                   for side, team_id in (("home", g.home_id), ("away", g.away_id))}
            usual = ratings.predict(g.home_id, g.away_id, bool(g.neutral))
            base = ratings.predict(g.home_id, g.away_id, bool(g.neutral), qbs["home"]["id"] if qbs["home"] else None,
                                   qbs["away"]["id"] if qbs["away"] else None)
            result = combine(params, base, usual)
            out[g.game_id] = _forecast_record(g, season, result, params, ratings, state, qbs)
    return out


def _starter(ratings, state: ReplayState, team_id: str, availability, season: int) -> dict | None:
    """The expected starting quarterback and what he's worth, or None with the layer off."""
    if not ratings.qb_layer:
        return None
    usual = ratings.team(team_id).qb
    pick = quarterbacks.expected_starter(team_id, usual, state.qb, availability, season)
    if pick["id"] is None:  # nobody healthy known: an unknown (new) quarterback
        pick["id"] = "unknown"
    name = state.qb.names.get(pick["id"]) or _roster_name(availability, team_id, pick["id"])
    return {**pick, "name": name, "usual_name": state.qb.names.get(pick["usual"] or ""),
            "value": ratings.qb_value(pick["id"]), "new": ratings.is_new(pick["id"])}


def _roster_name(availability, team_id: str, athlete_id: str) -> str | None:
    for a in (availability.rosters.get(team_id) if availability is not None else None) or []:
        if str(a.get("id")) == athlete_id:
            return a.get("displayName")
    return None


def _qb_entry(qb: dict | None) -> list[dict]:
    """The quarterback line kept with a forecast (and so with its lock): who starts, what he's worth,
    and, when he isn't the usual starter, why."""
    if not qb:
        return []
    entry = {"id": None if qb["id"] == "unknown" else qb["id"], "name": qb["name"], "pos": "QB", "role": "starter",
             "value": round(qb["value"], 2), "new": qb["new"]}
    if qb["usual"] and qb["usual"] != qb["id"]:
        entry.update({"usual_id": qb["usual"], "usual_name": qb["usual_name"], "usual_status": qb["status"], "reason": qb["reason"]})
    return [entry]


def _forecast_record(g, season, result, params, ratings, state, qbs: dict | None = None) -> dict:
    teams = {}
    for side, team_id in (("home", g.home_id), ("away", g.away_id)):
        r = ratings.team(team_id)
        teams[side] = {
            "team_id": team_id,
            "off": round(r.off, 2),
            "def": round(r.deff, 2),
            "net": round(r.net, 2),
            "record": record_text(*state.record_of(season, team_id)),
            "players": _qb_entry((qbs or {}).get(side)),  # the expected starting quarterback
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
