"""Job matcher: runs against the REAL skills.yaml and a mostly-real MCF fixture."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.engine.jobmatch import build_index, demanded_skills, rank_jobs
from app.jobmatch_service import skill_index
from app.main import app

JOBS = json.loads((Path(__file__).parent / "fixtures" / "mcf_jobs_sample.json").read_text())["results"]
POWER_GRAD = ["EE2101", "EE3015", "EE4532", "EE4524", "EE4530", "IE3102", "IE2108"]


@pytest.fixture(scope="module")
def index():
    return skill_index("ntu", "eee", "ay2025-26")


def test_every_spec_course_is_mapped(index):
    import yaml
    spec = yaml.safe_load((Path(__file__).resolve().parents[3] / "rulebook/ntu/eee/ay2025-26/specializations.yaml").read_text())
    codes = {c["code"] for c in spec["year3_major_prescribed_electives"]["list"]}
    for sp in spec["specializations"]:
        for k in ("design_electives", "technical_electives"):
            codes |= {c["code"] for c in sp.get(k, [])}
    assert codes - index.course_skills.keys() == set()


def test_skills_map_stays_unverified_until_checked(index):
    assert index.confidence == "unverified"


def test_noisy_mcf_tag_does_not_create_a_fake_skill(index):
    # The real ad is tagged "Boost C++" because it mentions Boost converters.
    demand = demanded_skills(index, JOBS[0])
    assert "power-electronics" in demand and "software-eng" not in demand


def test_power_grad_ranks_grad_power_job_first_and_flags_senior(index):
    out = rank_jobs(index, POWER_GRAD, JOBS, max_years=2)
    first = out["results"][0]
    assert first["uuid"] == "synthetic-0002"
    senior = next(r for r in out["results"] if r["uuid"] == JOBS[0]["uuid"])
    assert senior["too_senior"] is True
    pe = next(m for m in senior["matched"] if m["skill"] == "power-electronics")
    assert "EE4532" in pe["courses"] and "Power Electronics and Drives" in pe["resume_line"]


def test_gaps_point_to_courses_that_teach_them(index):
    out = rank_jobs(index, POWER_GRAD, JOBS, max_years=None)
    ml = next(r for r in out["results"] if r["uuid"] == "synthetic-0003")
    cv = next(g for g in ml["gaps"] if g["skill"] == "computer-vision")
    assert "IE4476" in cv["taught_by"]


def test_unknown_courses_are_reported_not_dropped(index):
    out = rank_jobs(index, ["EE4532", "ZZ9999"], JOBS)
    assert out["profile"]["unmapped_courses"] == ["ZZ9999"]


def test_build_index_rejects_undeclared_skill():
    doc = {"skills": {"list": [{"id": "a", "label": "A", "aliases": ["alpha"]}]},
           "course_skills": {"map": {"X1": ["b"]}}}
    with pytest.raises(ValueError):
        build_index(doc)


def test_api_jobmatch_with_supplied_jobs():
    r = TestClient(app).post("/jobmatch", json={"courses": POWER_GRAD, "jobs": JOBS})
    assert r.status_code == 200
    body = r.json()
    assert body["results"][0]["uuid"] == "synthetic-0002"
    assert "unverified" in body["caveat"]


def test_api_jobmatch_needs_a_source():
    r = TestClient(app).post("/jobmatch", json={"courses": ["EE4532"]})
    assert r.status_code == 422
