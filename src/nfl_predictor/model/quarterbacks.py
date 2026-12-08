"""Who played quarterback in each game, from the box scores (store: box/{season}.csv), and who
is expected to start the next one.

A quarterback here is anyone who has thrown at least QB_MIN_ATTEMPTS passes in one game, so a
receiver's trick-play pass doesn't make him one. For each team in each game:

- `drops`: each quarterback's dropbacks (passes + sacks). The ratings credit the team's points
  to its quarterbacks in proportion (ratings.py).
- `starter`: the quarterback a forecast made before kickoff would have used: last game's main
  quarterback if he played in this one at all (so a starter hurt in the first quarter still
  counts as the starter), else this game's main quarterback. The backtest predicts with it.

Before a game that hasn't happened, `expected_starter` takes the team's last main quarterback
unless the injury report rules him out (or he's off the roster), and then the healthy roster
quarterback with the most dropbacks.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import pandas as pd

QB_MIN_ATTEMPTS = 10
# injury-report words that mean he won't play: Doubtful players almost never do
OUT_STATUSES = {"out", "doubtful", "injured reserve", "suspension", "physically unable to perform", "pup", "reserve"}


@dataclass
class QbData:
    drops: dict[tuple[str, str], dict[str, float]] = field(default_factory=dict)  # (game, team) -> {qb: dropbacks}
    starters: dict[tuple[str, str], str] = field(default_factory=dict)  # (game, team) -> qb
    names: dict[str, str] = field(default_factory=dict)
    dropbacks: dict[str, float] = field(default_factory=dict)  # career, every game on file
    team_dropbacks: dict[tuple[str, str], dict[int, float]] = field(default_factory=dict)  # (team, qb) -> {season: n}

    @property
    def ids(self) -> list[str]:
        return sorted(self.names)


def build(box: pd.DataFrame, games: pd.DataFrame) -> QbData:
    """Quarterback shares and starters for every team-game with a box score."""
    out = QbData()
    if box is None or box.empty:
        return out
    b = box[["game_id", "date", "team_id", "athlete_id", "name", "pass_att", "sacked"]].copy()
    b["att"] = b["pass_att"].fillna(0).astype(float)
    b["drops"] = b["att"] + b["sacked"].fillna(0).astype(float)
    best = b.groupby("athlete_id")["att"].max()
    b = b[b["athlete_id"].isin(best[best >= QB_MIN_ATTEMPTS].index) & (b["drops"] > 0)]
    if b.empty:
        return out
    meta = games[["game_id", "season", "tip_utc"]].drop_duplicates("game_id")
    b = b.merge(meta, on="game_id", how="inner")
    b = b.sort_values(["date", "tip_utc", "game_id", "team_id", "drops"], ascending=[True, True, True, True, False], kind="stable")

    for aid, name in zip(b["athlete_id"], b["name"]):
        out.names[aid] = name  # sorted by date: the latest spelling wins
    for aid, drops in b.groupby("athlete_id")["drops"].sum().items():
        out.dropbacks[aid] = float(drops)
    for (team, aid, season), drops in b.groupby(["team_id", "athlete_id", "season"])["drops"].sum().items():
        out.team_dropbacks.setdefault((team, aid), {})[int(season)] = float(drops)

    last_main: dict[str, str] = {}
    for (game_id, team_id), rows in b.groupby(["game_id", "team_id"], sort=False):
        drops = {aid: float(d) for aid, d in zip(rows["athlete_id"], rows["drops"])}
        main = rows["athlete_id"].iloc[0]  # most dropbacks (sorted above)
        prev = last_main.get(team_id)
        out.drops[(game_id, team_id)] = drops
        out.starters[(game_id, team_id)] = prev if prev in drops else main
        last_main[team_id] = main
    return out


def expected_starter(team_id: str, usual: str | None, qb: QbData, availability, season: int) -> dict:
    """Who starts the next game: the usual starter unless the injury report (or the roster) says
    otherwise. Returns {"id", "usual", "status", "reason"}; "id" is None when no quarterback is known."""
    roster = (availability.rosters.get(team_id) if availability is not None else None) or []
    roster_qbs = [str(a["id"]) for a in roster if _pos(a) == "QB" and a.get("id")]

    def status_of(aid: str | None) -> str | None:
        if availability is None or aid is None:
            return None
        injury = availability.injury_for(team_id, aid, qb.names.get(aid))
        return (injury or {}).get("status")

    def out(aid: str | None) -> bool:
        return (status_of(aid) or "").strip().lower() in OUT_STATUSES

    status = status_of(usual)
    if usual is not None and not out(usual) and (not roster_qbs or usual in roster_qbs):
        return {"id": usual, "usual": usual, "status": status, "reason": None}
    reason = f"{status.lower()}" if usual is not None and out(usual) else "not on the roster"
    candidates = [aid for aid in roster_qbs if aid != usual and not out(aid)]
    if not candidates:
        return {"id": None, "usual": usual, "status": status, "reason": reason}

    def experience(aid: str) -> tuple[float, float, float]:
        mine = qb.team_dropbacks.get((team_id, aid), {})
        return mine.get(season, 0.0), sum(mine.values()), qb.dropbacks.get(aid, 0.0)

    pick = max(candidates, key=experience)
    return {"id": pick, "usual": usual, "status": status, "reason": reason}


def _pos(athlete: dict) -> str | None:
    pos = athlete.get("position")
    return (pos or {}).get("abbreviation") if isinstance(pos, dict) else pos
