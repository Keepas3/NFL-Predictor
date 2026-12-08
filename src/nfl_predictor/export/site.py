"""Write the JSON files the website reads (config.SITE_DATA_DIR).

    meta.json                 generated time, season, model summary, backtest headline
    days/index.json           every date with games this season, the season's weeks and the current one
    days/YYYY-MM-DD.json      that day's games: status, score, forecast / locked forecast, grade
    weeks/{type}-{week}.json  one NFL week's games (type 2 regular season, 3 postseason), in kickoff order
    games/{id}.json           every game of this season: breakdown, benchmarks, injuries, result
    teams/{ABBR}.json         one team: ratings, rating history, roster, injuries, schedule
    ratings.json              power ratings, best first
    standings.json            standings by division (ESPN), with each team's form and next game
    track-record.json         graded locked forecasts vs benchmarks
    predictions-{season}.csv  every locked forecast, for download
    seasons/index.json        every season on file, newest first, with its first and last game date
    seasons/{season}/         a finished season: games.json (every result) and standings.json
                              (final, with each team's playoff finish)
    players.json, players/    player stats: see export/players.py
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import math
import shutil
import time
from pathlib import Path

import pandas as pd

from nfl_predictor import config, store
from nfl_predictor.export import players as player_stats
from nfl_predictor.ingest import espn, parse
from nfl_predictor.model.engine import ReplayState, record_text
from nfl_predictor.model.predict import ModelParams
from nfl_predictor.tracking import grade
from nfl_predictor.tracking import locks as lock_rules

log = logging.getLogger(__name__)


def _abbr(team_id: str) -> str:
    t = config.teams().get(str(team_id))
    return t.abbr if t else str(team_id)


CSV_FIRST = ["date", "game_id", "away", "home", "basis", "locked_at", "tip_utc", "p_home", "away_pts", "home_pts",
             "margin", "total", "final_away", "final_home"]


def _write_predictions_csv(path: Path, predictions: list[dict], games: pd.DataFrame) -> None:
    """Every locked forecast, readable on its own: team abbreviations and the final score next to the numbers."""
    finals = games[(games["state"] == "post") & games["completed"]].set_index("game_id")[["home_pts", "away_pts"]]
    rows = []
    for p in predictions:
        row = {k: v for k, v in p.items() if k not in ("steps", "players", "benchmarks")} | (p.get("benchmarks") or {})
        row["away"], row["home"] = _abbr(p["away_id"]), _abbr(p["home_id"])
        if p["game_id"] in finals.index:
            final = finals.loc[p["game_id"]]
            row["final_home"], row["final_away"] = int(final["home_pts"]), int(final["away_pts"])
        rows.append(row)
    df = pd.DataFrame(rows)
    first = [c for c in CSV_FIRST if c in df.columns]
    df[first + [c for c in df.columns if c not in first]].to_csv(path, index=False, lineterminator="\n")


def _write(root: Path, rel: str, data) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False, default=_default), encoding="utf-8")


def _default(o):
    if hasattr(o, "item"):
        return o.item()
    if isinstance(o, (dt.date, dt.datetime)):
        return o.isoformat()
    raise TypeError(type(o))


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if f != f else f


def team_json(t: config.Team) -> dict:
    return {"id": t.id, "abbr": t.abbr, "name": t.name, "short": t.short_name, "color": t.color,
            "alt_color": t.alt_color, "conference": t.conference, "division": t.division}


def _int(v):
    return None if v is None or (isinstance(v, float) and v != v) else int(round(float(v)))


def _week_label(season_type, week) -> str | None:
    if week is None or week != week:
        return None
    week = int(week)
    if int(season_type) == 3:
        return POSTSEASON_LABELS.get(week, f"Postseason week {week}")
    return f"Week {week}"


POSTSEASON_LABELS = {1: "Wild Card", 2: "Divisional Round", 3: "Conference Championships", 4: "Super Bowl", 5: "Super Bowl"}


def export(
    games: pd.DataFrame,
    state: ReplayState,
    forecasts: dict[str, dict],
    predictions: list[dict],
    params: ModelParams,
    availability,
    history: dict[str, dict[str, float]],
    now: dt.datetime,
    out_dir: Path | None = None,
    past_standings: dict[int, list[dict]] | None = None,
    weeks: list[dict] | None = None,
    season: int | None = None,
    box: pd.DataFrame | None = None,
) -> str:
    """Write every file; returns a hash of the content (ignoring generated_at).
    `weeks`: the current season's calendar (parse.parse_calendar), for week labels and dates."""
    out_dir = out_dir or config.SITE_DATA_DIR
    tmp = out_dir.with_name(out_dir.name + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True, exist_ok=True)

    today = config.today_et(now)
    season = season or config.season_of(today)
    season_games = games[(games["season"].astype("Int64") == season)].copy()
    locks: dict[str, dict[str, dict]] = {}
    for p in predictions:
        locks.setdefault(p["game_id"], {})[p["basis"]] = p
    graded = grade.graded_rows(predictions, games)
    graded_by_id = graded.set_index("game_id").to_dict("index") if not graded.empty else {}
    labels = {(w["season_type"], w["week"]): w["label"] for w in weeks or []}

    ratings = state.ratings.solve()
    ranked = sorted(config.teams().values(), key=lambda t: ratings.team(t.id).net, reverse=True)
    rank = {t.id: i + 1 for i, t in enumerate(ranked)}

    def game_summary(g) -> dict:
        lock = locks.get(g.game_id, {})
        locked = lock.get("final") or lock.get("early")
        live = forecasts.get(g.game_id)
        shown = live if (g.state == "pre" and live) else locked
        postponed = g.state == "post" and not bool(g.completed)  # ESPN reports 0-0 for these
        week = _int(g.week)
        season_type = _int(g.season_type) or 2
        out = {
            "id": g.game_id,
            "date": g.date,
            "tip": g.tip_utc,
            "state": g.state,
            "detail": g.status_detail,
            "type": season_type,
            "week": week,
            "week_label": labels.get((season_type, week)) or _week_label(season_type, week),
            "home": _abbr(g.home_id),
            "away": _abbr(g.away_id),
            "home_pts": None if postponed else _num(g.home_pts),
            "away_pts": None if postponed else _num(g.away_pts),
            "postponed": postponed,
            "neutral": bool(g.neutral),
            "note": g.note if isinstance(g.note, str) else None,
            "lock": "final" if "final" in lock else ("early" if "early" in lock else None),
            "has_page": True,  # every game of the season has a games/{id}.json (below)
        }
        if shown:
            out["forecast"] = {k: shown[k] for k in ("p_home", "home_pts", "away_pts", "margin", "total")}
            out["forecast"]["source"] = "live" if shown is live else f"locked-{locked['basis']}"
        if g.game_id in graded_by_id:
            r = graded_by_id[g.game_id]
            out["grade"] = {"correct": None if r["correct"] is None or r["correct"] != r["correct"] else bool(r["correct"]),
                            "basis": r["basis"],
                            "margin_error": round(r["pred_margin"] - r["margin"], 1),
                            "total_error": round(r["pred_total"] - r["total"], 1)}
        return out

    # days: every date of the season with games (the whole schedule is known in advance)
    day_index = []
    for date_str, day_games in season_games.groupby("date"):
        rows = [game_summary(g) for g in day_games.sort_values(["tip_utc", "game_id"]).itertuples(index=False)]
        _write(tmp, f"days/{date_str}.json", {"date": date_str, "games": rows})
        day_index.append({"date": date_str, "games": len(rows), "week": rows[0]["week"], "type": rows[0]["type"]})
    week_index = []
    for w in weeks or []:
        dates = [d["date"] for d in day_index if d["type"] == w["season_type"] and d["week"] == w["week"]]
        week_index.append({**w, "dates": dates})
        in_week = season_games[(season_games["season_type"].astype("Int64") == w["season_type"])
                               & (season_games["week"].astype("Int64") == w["week"])]
        if dates:
            rows = [game_summary(g) for g in in_week.sort_values(["tip_utc", "game_id"]).itertuples(index=False)]
            _write(tmp, f"weeks/{w['season_type']}-{w['week']}.json", {**w, "dates": dates, "games": rows})
    current = next((w for w in week_index if w["dates"] and w["dates"][-1] >= today.isoformat()), None)
    _write(tmp, "days/index.json", {"season": season, "today": today.isoformat(), "days": day_index, "weeks": week_index,
                                    "current_week": {"season_type": current["season_type"], "week": current["week"]} if current else None})

    def record(team_id: str) -> str:
        return record_text(*state.record_of(season, team_id))

    # games (detail): every game of the season; the forecast parts only where there is one
    for g in season_games.itertuples(index=False):
        lock = locks.get(g.game_id, {})
        live = forecasts.get(g.game_id)
        upcoming = g.state == "pre"
        detail = {
            **game_summary(g),
            "venue": g.venue if isinstance(g.venue, str) else None,
            "venue_city": g.venue_city if isinstance(g.venue_city, str) else None,
            "current": live if g.state == "pre" else None,
            "locks": lock,
            "teams": {"home": team_json(config.teams()[g.home_id]), "away": team_json(config.teams()[g.away_id])},
            # today's injury report says nothing about a game already played
            "injuries": {side: _team_injuries(availability, tid) if upcoming else []
                         for side, tid in (("home", g.home_id), ("away", g.away_id))},
            "records": {side: record(tid) for side, tid in (("home", g.home_id), ("away", g.away_id))},
        }
        if g.game_id in graded_by_id:
            detail["graded"] = {k: (None if isinstance(v, float) and v != v else v) for k, v in graded_by_id[g.game_id].items()}
        _write(tmp, f"games/{g.game_id}.json", detail)

    # ratings
    rating_rows = []
    for t in ranked:
        r = ratings.team(t.id)
        w, l, ti = state.record_of(season, t.id)
        rating_rows.append({"rank": rank[t.id], "abbr": t.abbr, "name": t.name, "net": round(r.net, 2),
                            "off": round(r.off, 2), "def": round(r.deff, 2), "record": record_text(w, l, ti),
                            "win_share": round((w + ti / 2) / (w + l + ti), 3) if w + l + ti else None,
                            "conference": t.conference, "division": t.division})
    _write(tmp, "ratings.json", {"as_of": state.last_day, "home_field": round(ratings.home, 2),
                                 "league_pts": round(ratings.league_pts, 1), "teams": rating_rows})

    # teams
    for t in config.teams().values():
        tg = season_games[(season_games["home_id"] == t.id) | (season_games["away_id"] == t.id)]
        team_schedule = [game_summary(g) for g in tg.sort_values(["date", "tip_utc"]).itertuples(index=False)]
        _write(tmp, f"teams/{t.abbr}.json", {
            "team": team_json(t),
            "rank": rank[t.id],
            "rating": next(r for r in rating_rows if r["abbr"] == t.abbr),
            "history": [{"date": d, "net": round(v.get(t.id, 0.0), 2)} for d, v in sorted(history.items())],
            "roster": _roster(availability, t.id),
            "injuries": _team_injuries(availability, t.id),
            "schedule": team_schedule,
        })

    # finished seasons: results and final standings
    _archive(tmp, games, season, past_standings or {})

    # players: this season's totals, a page each, and every finished season's totals
    if box is None:
        box = store.load_box()
    player_stats.export_players(tmp, _write, box, games, season, availability, _week_label)

    # standings, with each team's last five results and next game (the home page's table)
    extras = _form_and_next(season_games, locks, forecasts, today)
    try:
        _write(tmp, "standings.json", _standings(extras))
    except Exception as exc:
        log.warning("standings failed: %s", exc)
        _write(tmp, "standings.json", {"conferences": []})

    # track record
    summary = grade.summarize(graded, predictions)
    graded_list = [] if graded.empty else [
        {k: (None if isinstance(v, float) and v != v else v) for k, v in row.items()}
        for row in graded.assign(home=graded["home_id"].map(_abbr), away=graded["away_id"].map(_abbr))
        .drop(columns=["home_id", "away_id"]).to_dict("records")
    ]
    _write(tmp, "track-record.json", {"summary": summary, "games": graded_list})
    if predictions:
        _write_predictions_csv(tmp / f"predictions-{season}.csv", [p for p in predictions if p.get("season") == season], games)

    backtest_path = config.CONFIG_DIR / "backtest_summary.json"
    meta = {
        "season": season,
        "season_label": config.season_label(season),
        "today": today.isoformat(),
        "model_version": params.version,
        "sigma": params.rating.sigma,
        "half_life_days": round(math.log(2) / params.rating.xi) if params.rating.xi > 0 else None,
        "season_carry": params.rating.season_carry,
        "home_field": round(ratings.home, 2),
        # the quarterback layer (ratings.py): None when it's off
        "quarterbacks": {"new_drops": params.rating.qb_new_drops, "new_qb": round(ratings.new_qb, 2),
                         "starters": _starter_ratings(ratings, state)} if ratings.qb_layer else None,
        # the injury layer (lineups.py): None when it's off
        "injuries": {"alpha": params.rating.inj_alpha, "pooled": params.rating.inj_pooled,
                     "coefs": {g: round(v, 2) for g, v in ratings.inj.items()}}
                    if ratings.inj else None,
        "lock_windows": {"early_hours": lock_rules.EARLY_LOCK_HOURS, "final_start_min": lock_rules.FINAL_WINDOW_START_MIN,
                         "final_end_min": lock_rules.FINAL_WINDOW_END_MIN},
        "ratings_as_of": state.last_day,
        "backtest": json.loads(backtest_path.read_text(encoding="utf-8")) if backtest_path.exists() else None,
        "teams": [team_json(t) for t in sorted(config.teams().values(), key=lambda t: t.abbr)],
    }
    _write(tmp, "meta.json", meta)
    digest = _hash_dir(tmp)
    meta["generated_at"] = now.astimezone(dt.UTC).isoformat(timespec="seconds")
    meta["content_hash"] = digest
    _write(tmp, "meta.json", meta)

    _swap_in(tmp, out_dir)
    return digest


def _starter_ratings(ratings, state: ReplayState) -> list[dict]:
    """Each team's quarterback of its last game and his rating, best first (the Methodology page)."""
    rows = []
    for t in config.teams().values():
        qb = ratings.team(t.id).qb
        if qb:
            rows.append({"team": t.abbr, "id": qb, "name": state.qb.names.get(qb), "value": round(ratings.qb_value(qb), 2),
                         "new": ratings.is_new(qb)})
    return sorted(rows, key=lambda r: -r["value"])


def _swap_in(tmp: Path, out_dir: Path) -> None:
    """Put the new export in place: a folder rename, so readers never see half of it.
    On Windows a file watcher (the Vite dev server) can hold the folders open and block
    the rename; then copy over the old export instead and remove what it no longer has."""
    for attempt in range(4):
        try:
            if out_dir.exists():
                shutil.rmtree(out_dir)
            tmp.replace(out_dir)
            return
        except PermissionError:
            time.sleep(0.25 * (attempt + 1))
    log.info("folder rename blocked (a file watcher?); copying the export into place instead")
    shutil.copytree(tmp, out_dir, dirs_exist_ok=True)
    fresh = {path.relative_to(tmp) for path in tmp.rglob("*") if path.is_file()}
    for path in [p for p in out_dir.rglob("*") if p.is_file()]:
        if path.relative_to(out_dir) not in fresh:
            path.unlink()
    shutil.rmtree(tmp, ignore_errors=True)


def _hash_dir(root: Path) -> str:
    h = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_file():
            h.update(str(path.relative_to(root)).encode())
            h.update(path.read_bytes())
    return h.hexdigest()[:16]


# ESPN keeps players on its injury list as "Active" once they are cleared: not news, so not shown.
CLEARED = {"active"}


def _listed(injury: dict | None) -> bool:
    return bool(injury) and (injury.get("status") or "").strip().lower() not in CLEARED


def _team_injuries(availability, team_id: str) -> list[dict]:
    if availability is None:
        return []
    rows = [i for i in availability.injuries.values() if i.get("team_id") == team_id and _listed(i)]
    return [{"id": i.get("athlete_id"), **{k: i.get(k) for k in ("name", "pos", "status", "injury", "return_date", "comment", "updated")}}
            for i in rows]


UNIT_ORDER = {"offense": 0, "defense": 1, "specialTeam": 2, "injuredReserveOrOut": 3, "suspended": 4, "practiceSquad": 5}


def _roster(availability, team_id: str) -> list[dict]:
    if availability is None:
        return []
    out = []
    for a in availability.rosters.get(team_id, []):
        athlete_id = str(a.get("id"))
        injury = availability.injury_for(team_id, athlete_id, a.get("displayName"))
        injury = injury if _listed(injury) else None
        out.append({
            "id": athlete_id,
            "name": a.get("displayName"),
            "pos": (a.get("position") or {}).get("abbreviation"),
            "jersey": a.get("jersey"),
            "unit": a.get("unit"),
            "age": a.get("age"),
            "height": a.get("height"),
            "weight": a.get("weight"),
            "experience": a.get("experience"),
            "college": a.get("college"),
            "status": injury.get("status") if injury else None,
            "injury": injury.get("injury") if injury else None,
        })
    out.sort(key=lambda r: (UNIT_ORDER.get(r["unit"], 9), r["pos"] or "", _int(r["jersey"]) if (r["jersey"] or "").isdigit() else 999))
    return out


FORM_GAMES = 5


def _result(us: float, them: float) -> str:
    return "W" if us > them else ("L" if us < them else "T")


def _playoff_finish(season_games: pd.DataFrame) -> dict[str, str]:
    """Per team abbreviation, how far it went: "Won Super Bowl", "Lost Super Bowl", "Lost Conf. Championship",
    "Lost Divisional Round", "Lost Wild Card". Teams that missed the playoffs are absent."""
    done = season_games[(season_games["state"] == "post") & season_games["completed"] & (season_games["season_type"] == 3)]
    if done.empty:
        return {}
    final_week = int(done["week"].max())
    names = {1: "Wild Card", 2: "Divisional Round", 3: "Conf. Championship"}
    out: dict[str, str] = {}
    for g in done.sort_values(["date", "tip_utc"]).itertuples(index=False):
        week = int(g.week)
        home_won = float(g.home_pts) > float(g.away_pts)
        for tid, won in ((g.home_id, home_won), (g.away_id, not home_won)):
            if week == final_week:
                out[_abbr(tid)] = "Won Super Bowl" if won else "Lost Super Bowl"
            elif not won:
                out[_abbr(tid)] = f"Lost {names.get(week, 'playoffs')}"
            else:
                out.setdefault(_abbr(tid), "")
    return {k: v for k, v in out.items() if v}


def _archive(tmp: Path, games: pd.DataFrame, current: int, past_standings: dict[int, list[dict]]) -> None:
    """seasons/index.json; for each finished season its games and final standings."""
    franchise = games[games["home_id"].map(config.is_franchise) & games["away_id"].map(config.is_franchise)]
    index = []
    for season, sg in sorted(franchise.groupby("season"), key=lambda kv: -int(kv[0])):
        season = int(season)
        index.append({"season": season, "label": config.season_label(season), "first": sg["date"].min(), "last": sg["date"].max()})
        if season >= current:
            continue
        sg = sg[(sg["state"] == "post") & sg["completed"]].sort_values(["date", "tip_utc", "game_id"])
        rows = []
        for g in sg.itertuples(index=False):
            periods = int(g.periods) if g.periods == g.periods and g.periods else 4
            season_type = int(g.season_type)
            rows.append({"id": g.game_id, "date": g.date, "tip": g.tip_utc if isinstance(g.tip_utc, str) else None,
                         "type": season_type, "week": _int(g.week), "week_label": _week_label(season_type, g.week),
                         "away": _abbr(g.away_id), "home": _abbr(g.home_id),
                         "away_pts": _int(g.away_pts), "home_pts": _int(g.home_pts), "ot": max(periods - 4, 0),
                         "note": g.note if isinstance(g.note, str) and g.note else None})
        _write(tmp, f"seasons/{season}/games.json", {"season": season, "games": rows})

        conferences = past_standings.get(season)
        if conferences:
            regular = sg[sg["season_type"] == 2]
            extras = _form_and_next(regular, dict.fromkeys(regular["game_id"]), {}, dt.date.max)
            for abbr, finish in _playoff_finish(sg).items():
                extras.setdefault(abbr, {})["playoffs"] = finish
            _write(tmp, f"seasons/{season}/standings.json", _standings(extras, conferences))
    _write(tmp, "seasons/index.json", {"current": current, "seasons": index})


def _form_and_next(season_games: pd.DataFrame, locks: dict, forecasts: dict, today: dt.date) -> dict[str, dict]:
    """Per team abbreviation: its last FORM_GAMES results (oldest first) and its next game."""
    done = season_games[(season_games["state"] == "post") & season_games["completed"]].sort_values(["date", "tip_utc"])
    upcoming = season_games[(season_games["state"] != "post") & (season_games["date"] >= today.isoformat())]
    upcoming = upcoming.sort_values(["date", "tip_utc"])
    out: dict[str, dict] = {}
    for t in config.teams().values():
        form = []
        for g in done[(done["home_id"] == t.id) | (done["away_id"] == t.id)].tail(FORM_GAMES).itertuples(index=False):
            home = g.home_id == t.id
            us, them = (g.home_pts, g.away_pts) if home else (g.away_pts, g.home_pts)
            form.append({"id": g.game_id, "date": g.date, "opp": _abbr(g.away_id if home else g.home_id), "home": home,
                         "result": _result(us, them), "score": f"{int(us)}-{int(them)}",
                         "has_page": True})
        nxt = None
        mine = upcoming[(upcoming["home_id"] == t.id) | (upcoming["away_id"] == t.id)]
        if not mine.empty:
            g = next(mine.itertuples(index=False))
            home = g.home_id == t.id
            f = forecasts.get(g.game_id) or ((locks.get(g.game_id) or {}).get("final") or (locks.get(g.game_id) or {}).get("early"))
            nxt = {"id": g.game_id, "date": g.date, "tip": g.tip_utc, "state": g.state, "opp": _abbr(g.away_id if home else g.home_id),
                   "home": home, "p_win": (round(f["p_home"] if home else 1 - f["p_home"], 3) if f else None),
                   "has_page": True}
        out[t.abbr] = {"form": form, "next": nxt}
    return out


def _standings(extras: dict[str, dict] | None = None, conferences: list[dict] | None = None) -> dict:
    """Standings by division (ESPN's live feed unless `conferences` is given), each row with its extras."""
    if conferences is None:
        conferences = parse.parse_standings(espn.standings())
    return {"conferences": [
        {"name": c["name"], "abbr": c.get("abbr"), "divisions": [
            {"name": d["name"], "teams": [{**r, **(extras or {}).get(r["abbr"], {})} for r in d["teams"]]}
            for d in c["divisions"]]}
        for c in conferences]}
