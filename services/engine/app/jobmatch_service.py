"""Glue between the rulebook loader and the pure job-matching engine."""
from __future__ import annotations

import functools
import json
import re

from .engine.jobmatch import SkillIndex, build_index
from .rulebook import RULEBOOK_ROOT, load_cohort

CATALOGUE_ROOT = RULEBOOK_ROOT.parent / "catalogue"


def _course_titles(bundle: dict, university: str, cohort: str) -> dict[str, str]:
    titles: dict[str, str] = {}
    cat = CATALOGUE_ROOT / university / cohort / "courses.json"
    if cat.exists():
        for code, c in json.loads(cat.read_text(encoding="utf-8")).get("courses", {}).items():
            if c.get("title"):
                titles[code] = c["title"].title()
    # Core course titles live in degree.yaml as "Analog Electronics (EE2102)".
    for m in re.finditer(r"([A-Za-z&/ ]+?) \(([A-Z]{2}\d{4})[ ,)]", json.dumps(bundle.get("degree") or {})):
        titles[m.group(2)] = m.group(1).strip()
    spec = bundle.get("specializations") or {}
    for c in (spec.get("year3_major_prescribed_electives") or {}).get("list", []):
        titles[c["code"]] = c["title"]
    for sp in spec.get("specializations", []):
        for k in ("design_electives", "technical_electives"):
            for c in sp.get(k, []):
                titles[c["code"]] = c["title"]
    # Official titles from NTU's Content of Courses win over everything above.
    for code, c in ((bundle.get("offerings") or {}).get("courses") or {}).items():
        if c.get("title"):
            titles[code] = c["title"]
    return titles


@functools.lru_cache(maxsize=8)
def skill_index(university: str, programme: str, cohort: str) -> SkillIndex:
    bundle = load_cohort(university, programme, cohort)
    if "skills" not in bundle:
        raise ValueError(f"No skills.yaml for {university}/{programme}/{cohort}")
    return build_index(bundle["skills"], _course_titles(bundle, university, cohort))


def elective_codes(bundle: dict) -> set[str]:
    """Courses a student picks: Year-3 MPEs plus every specialization elective."""
    spec = bundle.get("specializations") or {}
    codes = {c["code"] for c in (spec.get("year3_major_prescribed_electives") or {}).get("list", [])}
    for sp in spec.get("specializations", []):
        for k in ("design_electives", "technical_electives"):
            codes |= {c["code"] for c in sp.get(k, [])}
    return codes
