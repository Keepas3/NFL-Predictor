"""Turn (slimmed) ESPN JSON into flat rows. Tolerant: odd or missing fields become None.

Row shapes are the columns of the state files (see store.py).
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from nfl_predictor import config

# Team box-score fields we keep: ESPN's boxscore.teams[].statistics name -> our columns.
# Pairs written "9-16" or "28/43" are split in two.
_TEAM_STAT_FIELDS = {
    "firstDowns": ("first_downs",),
    "thirdDownEff": ("third_conv", "third_att"),
    "fourthDownEff": ("fourth_conv", "fourth_att"),
    "totalOffensivePlays": ("plays",),
    "totalYards": ("yards",),
    "netPassingYards": ("pass_yds",),
    "completionAttempts": ("pass_cmp", "pass_att"),
    "sacksYardsLost": ("sacked", "sack_yds"),
    "rushingYards": ("rush_yds",),
    "rushingAttempts": ("rush_att",),
    "redZoneAttempts": ("rz_conv", "rz_att"),
    "totalPenaltiesYards": ("penalties", "penalty_yds"),
    "turnovers": ("turnovers",),
    "fumblesLost": ("fumbles_lost",),
    "interceptions": ("ints_thrown",),
    "defensiveTouchdowns": ("def_td",),
    "possessionTime": ("possession_sec",),
}
TEAM_STATS = [
    "first_downs", "third_conv", "third_att", "fourth_conv", "fourth_att", "plays", "yards", "pass_yds",
    "pass_cmp", "pass_att", "sacked", "sack_yds", "rush_yds", "rush_att", "rz_conv", "rz_att", "penalties",
    "penalty_yds", "turnovers", "fumbles_lost", "ints_thrown", "def_td", "possession_sec",
]

# Player box-score groups -> {ESPN key: our columns}. A player listed in several groups
# (a QB who also ran) becomes one row with every group's columns filled in.
_PLAYER_KEYS = {
    "passing": {
        "completions/passingAttempts": ("pass_cmp", "pass_att"),
        "passingYards": ("pass_yds",),
        "passingTouchdowns": ("pass_td",),
        "interceptions": ("pass_int",),
        "sacks-sackYardsLost": ("sacked", "sack_yds"),
        "adjQBR": ("qbr",),
        "QBRating": ("rating",),
    },
    "rushing": {
        "rushingAttempts": ("rush_att",),
        "rushingYards": ("rush_yds",),
        "rushingTouchdowns": ("rush_td",),
        "longRushing": ("rush_long",),
    },
    "receiving": {
        "receptions": ("rec",),
        "receivingTargets": ("targets",),
        "receivingYards": ("rec_yds",),
        "receivingTouchdowns": ("rec_td",),
        "longReception": ("rec_long",),
    },
    "fumbles": {"fumbles": ("fumbles",), "fumblesLost": ("fumbles_lost",)},
    "defensive": {
        "totalTackles": ("tackles",),
        "soloTackles": ("solo",),
        "sacks": ("sacks",),
        "tacklesForLoss": ("tfl",),
        "passesDefended": ("pd",),
        "QBHits": ("qb_hits",),
        "defensiveTouchdowns": ("def_td",),
    },
    "interceptions": {"interceptions": ("ints",), "interceptionYards": ("int_yds",)},
    "kicking": {
        "fieldGoalsMade/fieldGoalAttempts": ("fgm", "fga"),
        "longFieldGoalMade": ("fg_long",),
        "extraPointsMade/extraPointAttempts": ("xpm", "xpa"),
        "totalKickingPoints": ("kick_pts",),
    },
    "punting": {"punts": ("punts",), "puntYards": ("punt_yds",)},
}
PLAYER_STATS = list(dict.fromkeys(c for keys in _PLAYER_KEYS.values() for cols in keys.values() for c in cols))


def _num(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).replace("+", "").strip()
    if ":" in text:  # possession time "32:04" -> seconds
        minutes, _, seconds = text.partition(":")
        try:
            return float(minutes) * 60 + float(seconds)
        except ValueError:
            return None
    try:
        return float(text)
    except ValueError:
        return None


def _split(value: Any, n: int) -> list[float | None]:
    if n == 1:
        return [_num(value)]
    text = str(value or "")
    sep = "/" if "/" in text else "-"
    parts = text.split(sep)
    if len(parts) != n:
        return [None] * n
    return [_num(p) for p in parts]


def _iso(value: str | None) -> str | None:
    """ESPN writes '2026-12-04T00:30Z'; normalise to '2026-12-04T00:30:00+00:00'."""
    if not value:
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.astimezone(dt.UTC).isoformat()


def et_date(kickoff_iso: str | None) -> str | None:
    if not kickoff_iso:
        return None
    return dt.datetime.fromisoformat(kickoff_iso).astimezone(config.ET).date().isoformat()


def parse_scoreboard(data: dict) -> list[dict]:
    """One row per game (franchise games only: no preseason, no Pro Bowl, no TBD playoff slots).
    `date` is the US Eastern date of kickoff."""
    rows = []
    for e in data.get("events", []):
        season = e.get("season") or {}
        season_type = season.get("type")
        comps = e.get("competitions") or []
        if not comps or season_type not in (2, 3):
            continue
        c = comps[0]
        teams = {t.get("homeAway"): t for t in c.get("competitors", [])}
        home, away = teams.get("home"), teams.get("away")
        if not home or not away:
            continue
        home_id, away_id = str(home.get("id")), str(away.get("id"))
        if not (config.is_franchise(home_id) and config.is_franchise(away_id)):
            continue
        kickoff = _iso(c.get("date") or e.get("date"))
        if not kickoff:
            continue
        status = (c.get("status") or e.get("status") or {}).get("type") or {}
        state = status.get("state") or "pre"
        venue = c.get("venue") or {}
        notes = [n.get("headline") for n in (c.get("notes") or []) if n.get("headline")]
        periods = (c.get("status") or {}).get("period")
        rows.append(
            {
                "game_id": str(e.get("id")),
                "season": season.get("year"),
                "season_type": season_type,
                "week": (e.get("week") or {}).get("number"),
                "date": et_date(kickoff),
                "tip_utc": kickoff,
                "state": state,
                "completed": bool(status.get("completed")),
                "status_detail": status.get("shortDetail") or status.get("detail"),
                "home_id": home_id,
                "away_id": away_id,
                "home_pts": _num(home.get("score")) if state != "pre" else None,
                "away_pts": _num(away.get("score")) if state != "pre" else None,
                "periods": periods if state == "post" else None,
                "neutral": bool(c.get("neutralSite")),
                "venue": venue.get("fullName"),
                "venue_city": (venue.get("address") or {}).get("city"),
                "indoor": venue.get("indoor"),
                "note": "; ".join(notes) or None,
            }
        )
    return rows


def parse_calendar(data: dict) -> list[dict]:
    """The weeks of the season a scoreboard belongs to: regular season and postseason, in order.
    Each: season_type, week, label ('Week 14', 'Wild Card'...), first and last ET date."""
    leagues = data.get("leagues") or [{}]
    out = []
    for part in leagues[0].get("calendar") or []:
        if not isinstance(part, dict):
            continue
        try:
            season_type = int(part.get("value"))
        except (TypeError, ValueError):
            continue
        if season_type not in (2, 3):
            continue
        for entry in part.get("entries") or []:
            try:
                week = int(entry.get("value"))
            except (TypeError, ValueError):
                continue
            start, end = _iso(entry.get("startDate")), _iso(entry.get("endDate"))
            if not start or not end:
                continue
            out.append({"season_type": season_type, "week": week, "label": entry.get("label") or f"Week {week}",
                        "start": et_date(start), "end": et_date(end)})
    return out


def parse_team_box(summary: dict) -> dict[str, dict]:
    """team_id -> {first_downs, ..., possession_sec} from a finished game's summary."""
    out: dict[str, dict] = {}
    for t in (summary.get("boxscore") or {}).get("teams", []):
        team_id = str((t.get("team") or {}).get("id"))
        stats: dict[str, float | None] = {k: None for k in TEAM_STATS}
        for s in t.get("statistics", []):
            fields = _TEAM_STAT_FIELDS.get(s.get("name"))
            if fields:
                for name, value in zip(fields, _split(s.get("displayValue"), len(fields))):
                    if stats[name] is None:  # ESPN lists `interceptions` twice
                        stats[name] = value
        out[team_id] = stats
    return out


def parse_player_box(summary: dict, game_id: str, date: str) -> list[dict]:
    """One row per player who shows up in any box-score group, with every group's numbers."""
    rows: dict[tuple[str, str], dict] = {}
    for side in (summary.get("boxscore") or {}).get("players", []):
        team_id = str((side.get("team") or {}).get("id"))
        for group in side.get("statistics", []):
            mapping = _PLAYER_KEYS.get(group.get("name"))
            if not mapping:
                continue
            keys = group.get("keys") or []
            for a in group.get("athletes", []):
                athlete = a.get("athlete") or {}
                if not athlete.get("id"):
                    continue
                key = (team_id, str(athlete["id"]))
                row = rows.get(key)
                if row is None:
                    row = rows[key] = {
                        "game_id": str(game_id),
                        "date": date,
                        "team_id": team_id,
                        "athlete_id": str(athlete["id"]),
                        "name": athlete.get("displayName"),
                        "pos": (athlete.get("position") or {}).get("abbreviation"),
                        **{k: None for k in PLAYER_STATS},
                    }
                for espn_key, raw in zip(keys, a.get("stats") or []):
                    fields = mapping.get(espn_key)
                    if fields:
                        for name, value in zip(fields, _split(raw, len(fields))):
                            row[name] = value
    return list(rows.values())


def parse_pregame(summary: dict) -> dict:
    """Benchmarks published before kickoff: ESPN FPI and the first sportsbook line."""
    out: dict[str, Any] = {"fpi_home": None, "market_spread_home": None, "market_total": None, "market_provider": None,
                           "ml_home": None, "ml_away": None}
    predictor = summary.get("predictor") or {}
    comps = ((summary.get("header") or {}).get("competitions") or [{}])[0]
    home_id = next((str(c.get("id")) for c in comps.get("competitors", []) if c.get("homeAway") == "home"), None)
    for side in ("homeTeam", "awayTeam"):
        team = predictor.get(side) or {}
        value = _num(team.get("gameProjection"))
        if value is None:
            continue
        if str(team.get("id")) == home_id:
            out["fpi_home"] = round(value / 100, 4)
            break
        if home_id is not None and team.get("id") is not None:
            out["fpi_home"] = round(1 - value / 100, 4)  # the away side's number; ties are ~0.5% and ignored
    if out["fpi_home"] is None and _num((predictor.get("homeTeam") or {}).get("gameProjection")) is not None:
        out["fpi_home"] = round(_num(predictor["homeTeam"]["gameProjection"]) / 100, 4)
    out.update(first_line(summary.get("pickcenter") or []))
    return out


def first_line(lines: list[dict]) -> dict:
    """The first sportsbook line with a spread or total, from a summary's `pickcenter` or the core
    API's odds items (same fields). In-game ("Live Odds") lines are skipped. Empty if none."""
    for p in lines:
        provider = (p.get("provider") or {}).get("name") or ""
        if "live" in provider.lower() or (p.get("spread") is None and p.get("overUnder") is None):
            continue
        # ESPN's `spread` is from the home team's side: -3.5 means home favoured by 3.5.
        return {
            "market_spread_home": _num(p.get("spread")),
            "market_total": _num(p.get("overUnder")),
            "market_provider": provider or None,
            "ml_home": _num((p.get("homeTeamOdds") or {}).get("moneyLine")),
            "ml_away": _num((p.get("awayTeamOdds") or {}).get("moneyLine")),
        }
    return {}


def parse_injury_list(data: dict) -> list[dict]:
    """League-wide /injuries -> one row per player."""
    rows = []
    for team in data.get("injuries", []):
        team_id = str(team.get("id"))
        for i in team.get("injuries", []):
            rows.append(_injury_row(team_id, i))
    return rows


def parse_game_injuries(summary: dict) -> list[dict]:
    rows = []
    for team in summary.get("injuries", []) or []:
        team_id = str((team.get("team") or {}).get("id"))
        for i in team.get("injuries", []):
            rows.append(_injury_row(team_id, i))
    return rows


def _injury_row(team_id: str, i: dict) -> dict:
    athlete = i.get("athlete") or {}
    details = i.get("details") or {}
    fantasy = (details.get("fantasyStatus") or {}).get("description")
    return {
        "team_id": team_id,
        "athlete_id": str(athlete["id"]) if athlete.get("id") else None,
        "name": athlete.get("displayName"),
        "pos": (athlete.get("position") or {}).get("abbreviation"),
        "status": i.get("status"),
        "fantasy_status": fantasy,
        "injury": details.get("type"),
        "return_date": details.get("returnDate"),
        "comment": i.get("shortComment"),
        "updated": i.get("date"),
    }


def parse_standings(data: dict) -> list[dict]:
    """ESPN's standings feed (level=3) as divisions of rows, best first, grouped under the two conferences:
    [{name: 'American Football Conference', abbr: 'AFC', divisions: [{name: 'AFC East', teams: [...]}]}]."""
    conferences = []
    for conf in data.get("children", []):
        divisions = []
        for div in conf.get("children", []) or [conf]:
            entries = []
            for e in (div.get("standings") or {}).get("entries", []):
                stats = {s.get("name") or s.get("abbreviation"): s.get("displayValue") for s in e.get("stats", [])}
                summaries = {s.get("type") or s.get("name"): s.get("summary") or s.get("displayValue") for s in e.get("stats", [])}
                entries.append({
                    "abbr": (e.get("team") or {}).get("abbreviation"),
                    "name": (e.get("team") or {}).get("displayName"),
                    "wins": stats.get("wins"), "losses": stats.get("losses"), "ties": stats.get("ties"),
                    "pct": stats.get("winPercent"), "seed": stats.get("playoffSeed"), "streak": stats.get("streak"),
                    "home": summaries.get("home") or stats.get("Home"), "road": summaries.get("road") or stats.get("Road"),
                    "div": summaries.get("vsdiv") or stats.get("vs. Div."), "conf": summaries.get("vsconf") or stats.get("vs. Conf."),
                    "pf": stats.get("pointsFor"), "pa": stats.get("pointsAgainst"), "diff": stats.get("differential"),
                    "clincher": stats.get("clincher"),
                })
            entries.sort(key=lambda r: (-_win_share(r), int(r["seed"]) if (r["seed"] or "").isdigit() else 99))
            divisions.append({"name": div.get("name"), "teams": entries})
        conferences.append({"name": conf.get("name"), "abbr": conf.get("abbreviation"), "divisions": divisions})
    return conferences


def _win_share(row: dict) -> float:
    w, l, t = (_num(row.get(k)) or 0.0 for k in ("wins", "losses", "ties"))
    games = w + l + t
    return (w + t / 2) / games if games else 0.0
