"""Is a tick due? Standard library only, so the workflow can answer in seconds before `uv sync`.

The workflow is pinged every ten minutes during game hours; most pings should find
nothing to do. Due when any of these holds (read from state.json, which every tick
writes):
- a game kicks off within 24 h and has no lock yet (early lock);
- a game kicks off within 80 min and has no final lock (final window is 75..5 min);
- a started game is past its kickoff by 3 h 30 min and has no result stored yet;
- the last full run is older than REFRESH_HOURS (injury news, flexed kickoff times);
- there is no state.json yet.
Deliberately generous: an unnecessary tick costs a minute; a missed lock is lost forever.

    python scripts/due_check.py [path/to/state.json]   ->  prints due=true|false
"""

from __future__ import annotations

import datetime as dt
import json
import os
import sys
from pathlib import Path

DEFAULT_STATE = Path(os.environ.get("NFL_STATE_DIR", Path(__file__).resolve().parents[1] / "state")) / "state.json"
EARLY_HOURS = 24
FINAL_CHECK_MINUTES = 80  # keep at or above tracking.locks.FINAL_WINDOW_START_MIN (a test checks)
RESULT_AFTER_MINUTES = 210
REFRESH_HOURS = 3


def _t(value: str) -> dt.datetime:
    return dt.datetime.fromisoformat(value)


def is_due(state: dict | None, now: dt.datetime) -> tuple[bool, str]:
    if not state:
        return True, "no state yet"
    last = state.get("last_run")
    if not last or now - _t(last) > dt.timedelta(hours=REFRESH_HOURS):
        return True, "periodic refresh"
    for g in state.get("upcoming", []):
        tip = _t(g["tip"])
        if tip <= now:  # started since the last run: wait for its result like any other
            if now - tip >= dt.timedelta(minutes=RESULT_AFTER_MINUTES):
                return True, f"result for {g['id']}"
            continue
        left = tip - now
        if not g.get("final") and left <= dt.timedelta(minutes=FINAL_CHECK_MINUTES):
            return True, f"final lock window for {g['id']}"
        if not g.get("early") and left <= dt.timedelta(hours=EARLY_HOURS):
            return True, f"early lock for {g['id']}"
    for g in state.get("awaiting_results", []):
        if now - _t(g["tip"]) >= dt.timedelta(minutes=RESULT_AFTER_MINUTES):
            return True, f"result for {g['id']}"
    return False, "nothing due"


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_STATE
    state = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    due, reason = is_due(state, dt.datetime.now(dt.UTC))
    line = f"due={'true' if due else 'false'}"
    print(f"{line}  ({reason})")
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as handle:
            handle.write(line + "\n")


if __name__ == "__main__":
    main()
