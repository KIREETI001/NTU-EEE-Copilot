"""Rank live MyCareersFuture jobs against the NTU EEE courses you took.

    cd services/engine
    python -m app.jobmatch_cli --courses EE3015,EE4532,EE4524,IE3102 \
        --query "power electronics engineer" --query "embedded engineer"

    # reverse mode: which courses / specialization fit a target role?
    python -m app.jobmatch_cli --plan --query "rf engineer" [--courses EE2101,EE3101]

    # offline / sandbox: rank a saved MCF response instead of calling the API
    python -m app.jobmatch_cli --courses EE3015,EE4532 --jobs-file saved.json

Nothing is stored: courses live only in this process. Grades are not needed.
"""
from __future__ import annotations

import argparse
import json
import sys

from .engine.jobmatch import plan_for_role, rank_jobs
from .rulebook import load_cohort
from .jobmatch_service import elective_codes, skill_index
from .mcf import McfUnavailable, search_jobs


def _load_jobs(args) -> list[dict]:
    jobs: list[dict] = []
    for path in args.jobs_file or []:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        jobs.extend(data["results"] if isinstance(data, dict) else data)
    for q in args.query or []:
        jobs.extend(search_jobs(q, limit=args.per_query))
    seen, uniq = set(), []
    for j in jobs:
        key = j.get("uuid") or id(j)
        if key not in seen:
            seen.add(key)
            uniq.append(j)
    return uniq


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--courses", default="", help="comma-separated course codes you passed")
    ap.add_argument("--plan", action="store_true", help="reverse mode: target role -> courses")
    ap.add_argument("--query", action="append", help="MyCareersFuture keyword search (repeatable)")
    ap.add_argument("--jobs-file", action="append", help="saved MCF /v2/jobs JSON (repeatable)")
    ap.add_argument("--per-query", type=int, default=50)
    ap.add_argument("--max-years", type=int, default=2, help="penalise ads asking for more years (-1 = off)")
    ap.add_argument("--top", type=int, default=15)
    ap.add_argument("--json", action="store_true", help="print raw JSON")
    ap.add_argument("--cohort", default="ay2025-26")
    args = ap.parse_args(argv)
    if not (args.query or args.jobs_file):
        ap.error("give at least one --query or --jobs-file")

    try:
        jobs = _load_jobs(args)
    except McfUnavailable as exc:
        print(f"{exc}\nSave a response from the URL in app/mcf.py and pass it with --jobs-file.", file=sys.stderr)
        return 2

    courses = [c for c in args.courses.split(",") if c.strip()]
    index = skill_index("ntu", "eee", args.cohort)
    if args.plan:
        bundle = load_cohort("ntu", "eee", args.cohort)
        plan = plan_for_role(index, jobs, courses, bundle["specializations"]["specializations"],
                             suggestable=elective_codes(bundle))
        if args.json:
            print(json.dumps(plan, indent=2))
            return 0
        print(f"{plan['postings']} postings scanned. What they ask for:")
        for s in plan["skills"][:12]:
            mark = "have" if s["have"] else "gap "
            print(f"  [{mark}] {s['share']:>4.0%}  {s['label']}" + (f"  ({', '.join(s['courses'])})" if s["courses"] else ""))
        print("\nCourses that close the most gaps:")
        for c in plan["suggested_courses"]:
            print(f"  {c['code']} {c['title'] or ''} -> {', '.join(c['adds'])}")
        print("\nSpecializations by demand coverage:")
        for sp in plan["specializations"][:4]:
            print(f"  {sp['coverage']:.0%}  {sp['name']}")
        print(f"\n{plan['caveat']}")
        return 0
    if not courses:
        ap.error("--courses is required unless --plan")
    out = rank_jobs(index, courses, jobs,
                    max_years=None if args.max_years < 0 else args.max_years, limit=args.top)
    if args.json:
        print(json.dumps(out, indent=2))
        return 0

    prof = out["profile"]
    print(f"Your evidenced skills ({len(prof['skills'])}): " +
          ", ".join(v["label"] for v in prof["skills"].values()))
    if prof["unmapped_courses"]:
        print(f"Not in skills map yet: {', '.join(prof['unmapped_courses'])}")
    print(f"\n{len(jobs)} postings scanned. Top {len(out['results'])}:\n")
    for i, r in enumerate(out["results"], 1):
        sal = f"${r['salary_min']}-{r['salary_max']}" if r["salary_min"] else "salary n/a"
        senior = f"  [asks {r['min_years_experience']}y+]" if r["too_senior"] else ""
        print(f"{i:>2}. {r['score']:.2f}  {r['title']} - {r['company']} ({sal}){senior}")
        for m in r["matched"][:4]:
            print(f"      + {m['resume_line']}")
        for g in r["gaps"][:3]:
            fix = f" (taught in {', '.join(g['taught_by'][:3])})" if g["taught_by"] else ""
            print(f"      - missing {g['label']}{fix}")
        if r["url"]:
            print(f"      {r['url']}")
    if out["recurring_gaps"]:
        print("\nGaps that keep coming up in your top matches:")
        for g in out["recurring_gaps"]:
            fix = f" -> {', '.join(g['taught_by'][:4])}" if g["taught_by"] else ""
            print(f"  {g['label']}: {g['jobs']} jobs{fix}")
    print(f"\n{out['caveat']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
