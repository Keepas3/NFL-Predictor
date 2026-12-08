"""Forecasts for upcoming games from the replayed model state; the injury report and rosters for the site."""

from __future__ import annotations

import datetime as dt
import logging
import unicodedata
from dataclasses import dataclass

import pandas as pd

from nfl_predictor import config
from nfl_predictor.ingest import espn, parse
from nfl_predictor.model import lineups, quarterbacks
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
    (the injury report and rosters): its last main quarterback unless he's ruled out. With the
    injury layer on, so do the other regular starters who will miss the game."""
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
            hq, aq = (qbs[s]["id"] if qbs[s] else None for s in ("home", "away"))
            hu = au = lineups.empty_groups() if state.regulars is not None else None  # nobody missing
            missing = {side: _missing(state, team_id, availability) for side, team_id in (("home", g.home_id), ("away", g.away_id))}
            hm, am = (missing[s][0] if missing[s] else None for s in ("home", "away"))
            usual = ratings.predict(g.home_id, g.away_id, bool(g.neutral), None, None, hu, au)
            qbs_only = ratings.predict(g.home_id, g.away_id, bool(g.neutral), hq, aq, hu, au)
            base = ratings.predict(g.home_id, g.away_id, bool(g.neutral), hq, aq, hm, am)
            result = combine(params, base, usual, qbs_only)
            out[g.game_id] = _forecast_record(g, season, result, params, ratings, state, qbs, missing)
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


def _missing(state: ReplayState, team_id: str, availability) -> tuple[dict, list[dict]] | None:
    """The team's expected missing starters by group and the players ruled out (injury layer only)."""
    if state.regulars is None:
        return None
    names = {aid: _roster_name(availability, team_id, aid) or state.lineups.names.get(aid)
             for aid in state.regulars.rates.get(team_id, {})}
    return lineups.expected_missing(team_id, state.regulars, availability, names)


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


def _out_entries(ratings, missing: tuple[dict, list[dict]] | None) -> list[dict]:
    """The regular starters ruled out, biggest effect first. Each adds his start rate to his group's
    missing value (lineups.py); `value` is what that does to his team's margin: his offense scores
    less, or the opponent scores more against his defense."""
    if not missing:
        return []
    rows = []
    for p in missing[1]:
        coef = ratings.inj.get(p["group"], 0.0)
        effect = (coef if p["group"] in lineups.OFFENSE_GROUPS else -coef) * p["rate"]
        rows.append({"id": p["id"], "name": p["name"], "pos": p["group"], "role": "out", "status": p["status"],
                     "rate": round(p["rate"], 2), "value": round(effect, 2)})
    rows.sort(key=lambda r: -abs(r["value"]))
    return rows


def _forecast_record(g, season, result, params, ratings, state, qbs: dict | None = None,
                     missing: dict | None = None) -> dict:
    teams = {}
    for side, team_id in (("home", g.home_id), ("away", g.away_id)):
        r = ratings.team(team_id)
        teams[side] = {
            "team_id": team_id,
            "off": round(r.off, 2),
            "def": round(r.deff, 2),
            "net": round(r.net, 2),
            "record": record_text(*state.record_of(season, team_id)),
            # the expected starting quarterback, then regular starters ruled out
            "players": _qb_entry((qbs or {}).get(side)) + _out_entries(ratings, (missing or {}).get(side)),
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
