"""MyCareersFuture public job-search client (the only network I/O for job matching).

Uses the same unauthenticated JSON endpoint the MyCareersFuture website reads:
GET https://api.mycareersfuture.gov.sg/v2/jobs?search=...&limit=...&page=...
It is undocumented and can change; failures raise McfUnavailable so callers can
fall back to a saved file. Search is literal keyword search: "power electronics
engineer" works, "fresh graduate electrical engineer" returns nothing.
"""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request

MCF_JOBS_URL = "https://api.mycareersfuture.gov.sg/v2/jobs"
_UA = "ntu-eee-copilot-jobmatch/0.1 (personal job search prototype)"


class McfUnavailable(RuntimeError):
    pass


def search_jobs(query: str, limit: int = 50, pages: int = 1, timeout: float = 20.0) -> list[dict]:
    limit = max(1, min(int(limit), 100))
    jobs: list[dict] = []
    for page in range(max(1, pages)):
        qs = urllib.parse.urlencode({"search": query, "limit": limit, "page": page})
        req = urllib.request.Request(f"{MCF_JOBS_URL}?{qs}",
                                     headers={"User-Agent": _UA, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.load(resp)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise McfUnavailable(f"MyCareersFuture not reachable: {exc}") from exc
        batch = data.get("results") or []
        jobs.extend(batch)
        if len(batch) < limit:
            break
    return jobs
