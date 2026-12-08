"""Player stats for the site, added up from the per-game box scores (store: box/{season}.csv).

    players.json                   this season: every player's regular-season and postseason totals
                                   (everyone who has played or is on a roster), each team's games played
                                   (for the rate-stat minimums), and the ids that have a page
    players/{id}.json              one player: bio, injury, every season's totals and game logs
    seasons/{season}/players.json  a finished season's totals, the same shape as players.json

Pages go to everyone who has played this season or is on a roster now; their logs go back to 2015.
A season is at most 21 games, so a page carries all of his logs (no file per season, as the NBA site needs).
Built in whole-table passes (one merge, one grouped sum, one pass over the log lines): player by
player would take minutes over twelve seasons.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pandas as pd

from nfl_predictor import config
from nfl_predictor.ingest.parse import PLAYER_STATS

MAX_STATS = ("rush_long", "rec_long", "fg_long")  # a season's longest, not a sum
PER_GAME_ONLY = ("qbr", "rating")  # passer rating and QBR don't add up; the site rebuilds rating from totals
SUM_STATS = [c for c in PLAYER_STATS if c not in MAX_STATS and c not in PER_GAME_ONLY]
LOG_STATS = list(PLAYER_STATS)

Write = Callable[[Path, str, object], None]


def _abbr(team_id) -> str:
    t = config.teams().get(str(team_id))
    return t.abbr if t else str(team_id)


def _clean(v):
    """A stat for the JSON: None for missing or zero (left out), ints where whole (sacks come in halves)."""
    if v is None:
        return None
    f = float(v)
    if f != f or f == 0:
        return None
    return int(f) if f.is_integer() else round(f, 1)


def _stats(row: dict, keys) -> dict:
    out = {}
    for k in keys:
        v = _clean(row.get(k))
        if v is not None:
            out[k] = v
    return out


def _team_games(games: pd.DataFrame) -> dict[int, dict[str, int]]:
    """Regular-season games each team has finished, by season."""
    done = games[(games["state"] == "post") & games["completed"].astype(bool) & (games["season_type"].astype("Int64") == 2)]
    out: dict[int, dict[str, int]] = {}
    for side in ("home_id", "away_id"):
        for (season, team_id), n in done.groupby([done["season"].astype(int), done[side]]).size().items():
            if config.is_franchise(team_id):
                by_team = out.setdefault(int(season), {})
                by_team[_abbr(team_id)] = by_team.get(_abbr(team_id), 0) + int(n)
    return out


def export_players(tmp: Path, write: Write, box: pd.DataFrame, games: pd.DataFrame, season: int, availability,
                   week_label: Callable[[int, int], str | None]) -> None:
    """Write players.json, every player page and every finished season's players.json."""
    team_games = _team_games(games)
    on_roster: dict[str, tuple[str, dict]] = {}
    if availability is not None:
        for team_id, athletes in availability.rosters.items():
            for a in athletes:
                if a.get("id"):
                    on_roster[str(a["id"])] = (team_id, a)

    if box is None or box.empty:
        b = pd.DataFrame(columns=["athlete_id", "game_id", "date", "season", "season_type", "week", "team_id", "name", "pos",
                                  "home_id", "away_id", "home_pts", "away_pts", *PLAYER_STATS])
    else:
        meta = games.reindex(columns=["game_id", "season", "season_type", "week", "home_id", "away_id", "home_pts", "away_pts"])
        b = box.drop(columns=[c for c in ("season",) if c in box.columns]).merge(meta, on="game_id", how="inner")
        teams = set(config.teams())
        b = b[b["home_id"].isin(teams) & b["away_id"].isin(teams)].copy()
        b["season"] = b["season"].astype(int)
        b["season_type"] = b["season_type"].astype(int)
        b = b[b["season_type"].isin([2, 3])]
        b["athlete_id"] = b["athlete_id"].astype(str)
        b = b.sort_values(["athlete_id", "date", "game_id"], kind="stable").reset_index(drop=True)  # oldest first

    # every (player, season, season type): totals, and the teams he played for in order
    totals: dict[tuple[str, int, int], dict] = {}
    teams_of: dict[tuple[str, int, int], list[str]] = {}
    if not b.empty:
        keys = ["athlete_id", "season", "season_type"]
        grouped = b.groupby(keys, sort=False)
        sums = grouped[SUM_STATS].sum(min_count=1)
        sums[list(MAX_STATS)] = grouped[list(MAX_STATS)].max()
        sums["gp"] = grouped.size()
        for key, row in sums.to_dict("index").items():
            totals[(key[0], int(key[1]), int(key[2]))] = {"gp": int(row.pop("gp")), **_stats(row, (*SUM_STATS, *MAX_STATS))}
        for key, ids in grouped["team_id"]:
            teams_of[(key[0], int(key[1]), int(key[2]))] = [_abbr(x) for x in dict.fromkeys(ids)]
    last_name = {aid: name for aid, name in zip(b["athlete_id"], b["name"])}  # sorted oldest first: the last wins
    last_pos = {aid: pos for aid, pos in zip(b["athlete_id"], b["pos"]) if isinstance(pos, str) and pos}

    def identity(aid: str) -> tuple[str | None, str | None, str | None]:
        """Name, position and current team: the roster's when he's on one, else the box score's."""
        team_id, a = on_roster.get(aid, (None, {}))
        pos = (a.get("position") or {}).get("abbreviation") if isinstance(a.get("position"), dict) else a.get("position")
        return a.get("displayName") or last_name.get(aid), pos or last_pos.get(aid), _abbr(team_id) if team_id else None

    def injury_of(aid: str) -> dict | None:
        if availability is None or aid not in on_roster:
            return None
        team_id, a = on_roster[aid]
        injury = availability.injury_for(team_id, aid, a.get("displayName"))
        if not injury or (injury.get("status") or "").strip().lower() in ("active", ""):
            return None
        return {k: injury.get(k) for k in ("status", "injury", "return_date", "comment")}

    # the same totals indexed both ways: by season (for the lists) and by player (for the pages)
    by_season: dict[tuple[int, int], list[str]] = {}
    by_player: dict[str, list[tuple[int, int]]] = {}
    for aid, ss, t in totals:
        by_season.setdefault((ss, t), []).append(aid)
        by_player.setdefault(aid, []).append((ss, t))

    def rows_for(s: int, season_type: int, current: bool) -> list[dict]:
        out = []
        for aid in by_season.get((s, season_type), []):
            ss, t, tot = s, season_type, totals[(aid, s, season_type)]
            if current:
                name, pos, team_now = identity(aid)
            else:  # an earlier season: his name then; a position only if a roster (or box score) gives one
                name, pos, team_now = last_name.get(aid), identity(aid)[1], None
            played_for = teams_of.get((aid, ss, t), [])
            row = {"id": aid, "name": name, "team": team_now or (played_for[-1] if played_for else None), "pos": pos, **tot}
            if len(played_for) > 1:
                row["teams"] = played_for
            if current:
                status = (injury_of(aid) or {}).get("status")
                if status:
                    row["status"] = status
            out.append(row)
        out.sort(key=lambda r: (r["name"] or ""))
        return out

    # the pages: everyone who has played this season or is on a roster
    this_season = set(by_season.get((season, 2), [])) | set(by_season.get((season, 3), []))
    wanted = this_season | set(on_roster)

    # this season's list: the roster players without a game yet are in it too (no stats)
    regular = rows_for(season, 2, True)
    listed = {r["id"] for r in regular}
    for aid in sorted(set(on_roster) - listed):
        name, pos, team_now = identity(aid)
        row = {"id": aid, "name": name, "team": team_now, "pos": pos, "gp": 0}
        status = (injury_of(aid) or {}).get("status")
        if status:
            row["status"] = status
        regular.append(row)
    write(tmp, "players.json", {"season": season, "season_label": config.season_label(season),
                                "team_games": team_games.get(season, {}), "players": regular,
                                "post": rows_for(season, 3, True), "page_ids": sorted(wanted)})

    # finished seasons, for the Players page's season picker
    for s in sorted({s for (s, _t) in by_season if s != season}):
        write(tmp, f"seasons/{s}/players.json", {"season": s, "season_label": config.season_label(s),
                                                 "team_games": team_games.get(s, {}), "players": rows_for(s, 2, False),
                                                 "post": rows_for(s, 3, False)})

    # game log lines of the players with a page, in one pass over plain lists
    mine = b[b["athlete_id"].isin(wanted)]
    cols = ["athlete_id", "game_id", "date", "season", "season_type", "week", "team_id", "home_id", "away_id",
            "home_pts", "away_pts", *LOG_STATS]
    logs: dict[str, dict[int, list[dict]]] = {}
    for r in zip(*(mine[c].tolist() for c in cols)):
        v = dict(zip(cols, r))
        home = v["team_id"] == v["home_id"]
        us, them = (v["home_pts"], v["away_pts"]) if home else (v["away_pts"], v["home_pts"])
        known = us is not None and them is not None and us == us and them == them
        week = None if v["week"] is None or v["week"] != v["week"] else int(v["week"])
        line = {"id": v["game_id"], "date": v["date"], "type": v["season_type"], "week": week_label(v["season_type"], week),
                "team": _abbr(v["team_id"]), "opp": _abbr(v["away_id"] if home else v["home_id"]), "home": bool(home),
                "result": ("W" if us > them else "L" if us < them else "T") if known else None,
                "score": f"{int(us)}-{int(them)}" if known else None, **_stats(v, LOG_STATS)}
        logs.setdefault(v["athlete_id"], {}).setdefault(v["season"], []).append(line)

    for aid in wanted:
        name, pos, team_now = identity(aid)
        _team_id, a = on_roster.get(aid, (None, {}))
        his_logs = logs.get(aid, {})

        def lines_of(season_type: int) -> list[dict]:
            keys = sorted((s, t) for (s, t) in by_player.get(aid, []) if t == season_type)
            return [{"season": s, "label": config.season_label(s), "teams": teams_of.get((aid, s, t), []), **totals[(aid, s, t)]}
                    for s, t in keys]

        seasons = lines_of(2)
        write(tmp, f"players/{aid}.json", {
            "id": aid, "name": name, "pos": pos, "team": team_now or (seasons[-1]["teams"][-1] if seasons and seasons[-1]["teams"] else None),
            "on_roster": aid in on_roster, "jersey": a.get("jersey"), "age": a.get("age"), "height": a.get("height"),
            "weight": a.get("weight"), "experience": a.get("experience"), "college": a.get("college"),
            "headshot": bool(a.get("headshot")), "injury": injury_of(aid),
            "season": season, "season_label": config.season_label(season),
            "seasons": seasons, "post": lines_of(3),
            "log": his_logs.get(season, [])[::-1],  # newest first
            # earlier seasons' logs, newest season first; at most 21 games a season, so they ride along
            "past_logs": [{"season": s, "label": config.season_label(s), "games": his_logs[s][::-1]}
                          for s in sorted(his_logs, reverse=True) if s != season],
        })
