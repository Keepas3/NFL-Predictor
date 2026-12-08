"""One shared HTTP session, so connections are reused (copied from soccer-predictor).

A fresh `requests.get` opens a new TLS connection each time, most of a request's
cost; a kept-alive session made ESPN calls about 5x faster there. Cookies are off:
these are anonymous reads and nothing should carry state between them.
"""

from __future__ import annotations

from http.cookiejar import DefaultCookiePolicy

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


def _new_session(retry: Retry | int) -> requests.Session:
    session = requests.Session()
    session.cookies.set_policy(DefaultCookiePolicy(allowed_domains=[]))
    session.headers["User-Agent"] = "nfl-forecaster/0.1 (+static site; low-volume)"
    adapter = HTTPAdapter(pool_connections=8, pool_maxsize=16, max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


# Connection failures and 5xx/429 are retried with backoff; GETs are safe to repeat.
_session = _new_session(
    Retry(total=4, connect=3, read=2, status=3, backoff_factor=1.0, status_forcelist=(429, 500, 502, 503, 504))
)


def get(url: str, **kwargs) -> requests.Response:
    return _session.get(url, **kwargs)
