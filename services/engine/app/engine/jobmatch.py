"""Course-evidenced job matching (pure functions, no I/O).

Given the course codes a student has passed and a list of job postings (the
MyCareersFuture v2 shape), rank the postings by how much of what each job asks
for is backed by a specific course, and say:

  * which demanded skills you can evidence, and with which course;
  * which demanded skills you can't, and which courses in the catalogue teach them;
  * whether the posting is realistically open to a fresh graduate.

Privacy: the course list is an argument, never stored. Grades are not needed and
not accepted. The skills map comes from rulebook/<cohort>/skills.yaml and is
`unverified` (labels are our reading of NTU course outlines); every result says so.
"""
from __future__ import annotations

import html
import re
from dataclasses import dataclass, field

# Where a demanded skill was found in a posting, and how much that counts.
_WEIGHT_TITLE = 3.0
_WEIGHT_TAG = 1.5
_WEIGHT_BODY = 1.0

# An ad where we recognise only one or two skills shouldn't score 100%: the
# denominator is at least this much skill-weight (about two title-level skills).
_UNDERSTOOD_FLOOR = 6.0

_TAG_RE = re.compile(r"<[^>]+>")
# "min. 8 years' experience", "3+ years of experience", "experience of 5 years".
# MCF's minimumYearsExperience field often disagrees with the ad text.
_YEARS_RE = re.compile(
    r"(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)\b[^.]{0,40}?experience"
    r"|experience[^.]{0,30}?(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)\b"
)


@dataclass(frozen=True)
class SkillDef:
    id: str
    label: str
    patterns: tuple[re.Pattern, ...]


@dataclass
class SkillIndex:
    skills: dict[str, SkillDef]
    course_skills: dict[str, list[str]]
    course_titles: dict[str, str] = field(default_factory=dict)
    confidence: str = "unverified"

    def teaches(self, skill_id: str) -> list[str]:
        return sorted(c for c, ids in self.course_skills.items() if skill_id in ids)


def _alias_pattern(alias: str) -> re.Pattern:
    # Word-ish boundaries that also work for aliases containing '/', '-', '+'.
    return re.compile(r"(?<![a-z0-9])" + re.escape(alias.lower()) + r"(?![a-z0-9])")


def build_index(skills_doc: dict, course_titles: dict[str, str] | None = None) -> SkillIndex:
    """Compile the rulebook skills.yaml dict into a matcher index."""
    skills: dict[str, SkillDef] = {}
    for s in skills_doc["skills"]["list"]:
        pats = tuple(_alias_pattern(a) for a in s.get("aliases", []) if len(a.strip()) >= 3)
        skills[s["id"]] = SkillDef(id=s["id"], label=s["label"], patterns=pats)
    course_skills = {k.upper(): list(v) for k, v in skills_doc["course_skills"]["map"].items()}
    unknown = {i for ids in course_skills.values() for i in ids} - skills.keys()
    if unknown:
        raise ValueError(f"skills.yaml maps courses to undeclared skills: {sorted(unknown)}")
    return SkillIndex(
        skills=skills,
        course_skills=course_skills,
        course_titles=dict(course_titles or {}),
        confidence=skills_doc["skills"].get("confidence", "unverified"),
    )


def profile_from_courses(index: SkillIndex, courses: list[str]) -> dict:
    """skill_id -> [course codes that evidence it]. Unknown codes are reported, not dropped silently."""
    evidence: dict[str, list[str]] = {}
    unmapped: list[str] = []
    for raw in courses:
        code = raw.strip().upper()
        if not code:
            continue
        ids = index.course_skills.get(code)
        if not ids:
            unmapped.append(code)
            continue
        for sid in ids:
            evidence.setdefault(sid, [])
            if code not in evidence[sid]:
                evidence[sid].append(code)
    return {"evidence": evidence, "unmapped_courses": sorted(set(unmapped))}


def _plain(text: str | None) -> str:
    return html.unescape(_TAG_RE.sub(" ", text or "")).lower()


def effective_years(job: dict) -> int | None:
    """The larger of MCF's field and what the ad text asks for (it often says more)."""
    field_years = job.get("minimumYearsExperience")
    text = _plain(job.get("description"))
    found = [int(a or b) for a, b in _YEARS_RE.findall(text)]
    found = [y for y in found if y <= 25]
    vals = [y for y in [field_years if isinstance(field_years, (int, float)) else None,
                        min(found) if found else None] if y is not None]
    return int(max(vals)) if vals else None


def _dedupe_key(job: dict) -> tuple:
    company = ((job.get("postedCompany") or {}).get("name") or "").strip().lower()
    salary = (job.get("salary") or {}).get("minimum")
    return (" ".join((job.get("title") or "").lower().split()), company, salary)


def dedupe_jobs(jobs: list[dict]) -> list[dict]:
    """Agencies repost the same ad under new ids; keep the first of each."""
    seen, out = set(), []
    for j in jobs:
        k = _dedupe_key(j)
        if k not in seen:
            seen.add(k)
            out.append(j)
    return out


def demanded_skills(index: SkillIndex, job: dict) -> dict[str, float]:
    """skill_id -> weight, from the posting's title, MCF skill tags and description.

    MCF's own tags are noisy (a 'Boost converter' ad gets tagged 'Boost C++'),
    so tags are one signal among three, never the only one.
    """
    title = _plain(job.get("title"))
    body = _plain(job.get("description"))
    tags = " | ".join(_plain(t.get("skill")) for t in job.get("skills") or [])
    out: dict[str, float] = {}
    for sid, sdef in index.skills.items():
        w = 0.0
        if any(p.search(title) for p in sdef.patterns):
            w += _WEIGHT_TITLE
        if any(p.search(tags) for p in sdef.patterns):
            w += _WEIGHT_TAG
        if any(p.search(body) for p in sdef.patterns):
            w += _WEIGHT_BODY
        if w:
            out[sid] = w
    return out


def score_job(index: SkillIndex, profile: dict, job: dict, max_years: int | None = 2) -> dict:
    evidence = profile["evidence"]
    demand = demanded_skills(index, job)
    total = sum(demand.values())
    matched, gaps = [], []
    for sid, w in sorted(demand.items(), key=lambda kv: -kv[1]):
        label = index.skills[sid].label
        if sid in evidence:
            courses = evidence[sid]
            matched.append({
                "skill": sid, "label": label, "weight": w, "courses": courses,
                "resume_line": f"{label}: " + "; ".join(
                    f"{c}" + (f" {index.course_titles[c]}" if c in index.course_titles else "")
                    for c in courses),
            })
        else:
            gaps.append({"skill": sid, "label": label, "weight": w,
                         "taught_by": index.teaches(sid)})
    have = sum(m["weight"] for m in matched)
    coverage = (have / total) if total else 0.0

    years = effective_years(job)
    too_senior = max_years is not None and years is not None and years > max_years
    score = (have / max(total, _UNDERSTOOD_FLOOR)) * (0.35 if too_senior else 1.0)

    salary = job.get("salary") or {}
    company = (job.get("postedCompany") or {}).get("name")
    return {
        "uuid": job.get("uuid"),
        "title": job.get("title"),
        "company": company,
        "url": (job.get("metadata") or {}).get("jobDetailsUrl"),
        "min_years_experience": years,
        "too_senior": too_senior,
        "salary_min": salary.get("minimum"),
        "salary_max": salary.get("maximum"),
        "score": round(score, 3),
        "coverage": round(coverage, 3),
        "matched": matched,
        "gaps": gaps,
    }


def rank_jobs(index: SkillIndex, courses: list[str], jobs: list[dict],
              max_years: int | None = 2, limit: int = 20) -> dict:
    profile = profile_from_courses(index, courses)
    scored = [score_job(index, profile, j, max_years) for j in dedupe_jobs(jobs)]
    scored.sort(key=lambda r: (-r["score"], r["min_years_experience"] or 0))

    # Gaps that recur across the top results are the ones worth closing.
    top = scored[:limit]
    gap_counts: dict[str, int] = {}
    for r in top:
        for g in r["gaps"]:
            gap_counts[g["skill"]] = gap_counts.get(g["skill"], 0) + 1
    recurring = [
        {"skill": sid, "label": index.skills[sid].label, "jobs": n,
         "taught_by": [c for c in index.teaches(sid) if c not in {x.upper() for x in courses}]}
        for sid, n in sorted(gap_counts.items(), key=lambda kv: -kv[1]) if n >= 2
    ]
    return {
        "profile": {
            "skills": {sid: {"label": index.skills[sid].label, "courses": cs}
                       for sid, cs in profile["evidence"].items()},
            "unmapped_courses": profile["unmapped_courses"],
        },
        "results": top,
        "recurring_gaps": recurring,
        "confidence": index.confidence,
        "caveat": ("Course coverage is read from NTU course outlines, but the skill labels are "
                   "our interpretation (unverified). Treat matches as leads, not verdicts."),
    }


# --- Reverse mode: target role -> courses ------------------------------------

def plan_for_role(index: SkillIndex, jobs: list[dict], taken: list[str] | None = None,
                  specializations: list[dict] | None = None, max_courses: int = 6,
                  suggestable: set[str] | None = None) -> dict:
    """What does the market for this role ask for, and which courses get you there?

    `jobs` are postings for the target role (e.g. an MCF search). Skills are
    ranked by the share of postings that ask for them; courses are picked
    greedily by how much still-uncovered demand they add; specializations are
    ranked by how much demand their electives cover.
    """
    taken_set = {c.strip().upper() for c in (taken or []) if c.strip()}
    have = profile_from_courses(index, list(taken_set))["evidence"]
    jobs = dedupe_jobs(jobs)
    n = len(jobs)
    freq: dict[str, int] = {}
    for j in jobs:
        for sid in demanded_skills(index, j):
            freq[sid] = freq.get(sid, 0) + 1
    demand = {sid: c / n for sid, c in freq.items()} if n else {}

    skills_out = [
        {"skill": sid, "label": index.skills[sid].label, "share": round(s, 3),
         "have": sid in have, "courses": have.get(sid, [])}
        for sid, s in sorted(demand.items(), key=lambda kv: -kv[1])
    ]

    # Greedy cover of the demand you can't yet evidence.
    uncovered = {sid: s for sid, s in demand.items() if sid not in have}
    picks = []
    # Only suggest courses a student actually chooses (electives / MPEs), never core.
    pool = suggestable if suggestable is not None else set(index.course_skills)
    candidates = {c for c in index.course_skills if c in pool and c not in taken_set}
    while uncovered and len(picks) < max_courses:
        best, gain = None, 0.0
        for c in sorted(candidates):
            g = sum(uncovered.get(sid, 0.0) for sid in index.course_skills[c])
            if g > gain + 1e-9:
                best, gain = c, g
        if not best or gain < 0.05:
            break
        covers = [sid for sid in index.course_skills[best] if sid in uncovered]
        picks.append({"code": best, "title": index.course_titles.get(best),
                      "adds": [index.skills[s].label for s in covers], "gain": round(gain, 3)})
        for sid in covers:
            uncovered.pop(sid, None)
        candidates.discard(best)

    specs_out = []
    for sp in specializations or []:
        codes = [c["code"] for k in ("design_electives", "technical_electives") for c in sp.get(k, [])]
        sids = {sid for c in codes for sid in index.course_skills.get(c, [])}
        cover = sum(demand.get(sid, 0.0) for sid in sids)
        total = sum(demand.values()) or 1.0
        specs_out.append({"slug": sp["slug"], "name": sp["name"], "coverage": round(cover / total, 3),
                          "confidence": sp.get("confidence")})
    specs_out.sort(key=lambda s: -s["coverage"])

    return {
        "postings": n,
        "skills": skills_out,
        "suggested_courses": picks,
        "specializations": specs_out,
        "confidence": index.confidence,
        "caveat": ("Demand comes from the postings searched; course picks come from an "
                   "unverified course-to-skill map. Check prerequisites and availability in the rulebook."),
    }
