import json
from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture(autouse=True)
def isolated_dirs(tmp_path, monkeypatch):
    """Every test gets its own empty state/cache/site folders; nothing touches the real ones."""
    from nfl_predictor import config

    monkeypatch.setattr(config, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path / "cache")
    monkeypatch.setattr(config, "SITE_DATA_DIR", tmp_path / "site")
    yield tmp_path


@pytest.fixture
def no_network(monkeypatch):
    """Fail loudly if code under test tries to reach ESPN."""
    from nfl_predictor.ingest import http_session

    def refuse(*args, **kwargs):
        raise AssertionError("network access in a test")

    monkeypatch.setattr(http_session, "get", refuse)
