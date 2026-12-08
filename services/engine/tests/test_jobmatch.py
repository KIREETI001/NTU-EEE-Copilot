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
    assert "EE4532" in pe["courses"] and "Power Electronics & Drives" in pe["resume_line"]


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


def test_plan_for_role_suggests_courses_for_missing_demand(index):
    from app.engine.jobmatch import plan_for_role
    from app.rulebook import load_cohort
    specs = load_cohort("ntu", "eee", "ay2025-26")["specializations"]["specializations"]
    power_ads = [JOBS[0], JOBS[1]]
    out = plan_for_role(index, power_ads, taken=["EE2101"], specializations=specs)
    assert out["postings"] == 2
    picked = [c["code"] for c in out["suggested_courses"]]
    assert any(c in picked for c in ("EE3015", "EE4532", "EE4524", "EE4534"))
    assert out["specializations"][0]["slug"] == "power-clean-energy"
    assert "EE2101" not in picked


def test_plan_for_role_skips_what_you_already_have(index):
    from app.engine.jobmatch import plan_for_role
    out = plan_for_role(index, [JOBS[2]], taken=["IE4424", "IE4476", "IE4483"])
    assert all(s["have"] for s in out["skills"] if s["skill"] in ("machine-learning", "computer-vision"))
    assert not any(c["code"] in ("IE4424", "IE4476") for c in out["suggested_courses"])


def test_api_plan():
    r = TestClient(app).post("/jobmatch/plan", json={"jobs": JOBS[:2], "taken": []})
    assert r.status_code == 200 and r.json()["suggested_courses"]


def test_matches_golden_file_shared_with_explorer(index):
    """The Explorer's TS port asserts against the same golden file."""
    from app.engine.jobmatch import plan_for_role
    from app.jobmatch_service import elective_codes
    from app.rulebook import load_cohort
    golden = json.loads((Path(__file__).parent / "fixtures" / "jobmatch_golden.json").read_text())
    out = rank_jobs(index, golden["courses"], JOBS)
    got = [{"uuid": r["uuid"], "score": r["score"], "matched": [m["skill"] for m in r["matched"]],
            "gaps": [g["skill"] for g in r["gaps"]]} for r in out["results"]]
    assert got == golden["rank"]
    b = load_cohort("ntu", "eee", "ay2025-26")
    plan = plan_for_role(index, JOBS, golden["plan_taken"], b["specializations"]["specializations"],
                         suggestable=elective_codes(b))
    assert [c["code"] for c in plan["suggested_courses"]] == golden["plan_courses"]
    assert [s["slug"] for s in plan["specializations"]] == golden["plan_specs"]


YEARS_CASES = [
    ("min. 8 years’ experience in the same industry", 1, 8),
    ("3+ years of experience designing converters", 2, 3),
    ("Experience: 2-4 years", 0, 2),
    ("more than 100 years in existence", 1, 1),
    ("fresh graduates welcome", None, None),
]


@pytest.mark.parametrize("text,field,expected", YEARS_CASES)
def test_effective_years_reads_the_ad_text(text, field, expected):
    from app.engine.jobmatch import effective_years
    assert effective_years({"description": text, "minimumYearsExperience": field}) == expected


def test_reposted_duplicates_are_collapsed(index):
    dup = dict(JOBS[1], uuid="repost-of-0002")
    out = rank_jobs(index, POWER_GRAD, JOBS + [dup])
    assert len(out["results"]) == len(JOBS)


def test_thin_ads_cannot_score_100(index):
    thin = {"uuid": "thin", "title": "Engineer", "description": "Knowledge of power systems.",
            "skills": [], "minimumYearsExperience": 0}
    r = rank_jobs(index, POWER_GRAD, [thin])["results"][0]
    assert r["coverage"] == 1.0 and r["score"] < 0.5


def test_soft_skill_and_idiom_false_positives_are_gone(index):
    ad = {"title": "Software Engineer", "skills": [{"skill": "Great communications skills"}],
          "description": "Our team is laser focused. Drives innovation. Network of partners."}
    d = demanded_skills(index, ad)
    assert not ({"communications", "optical", "power-electronics"} & d.keys())


def test_ay2026_offerings_refresh_is_wired_in():
    from app.rulebook import load_cohort
    from app.jobmatch_service import skill_index

    bundle = load_cohort("ntu", "eee", "ay2025-26")
    offered = bundle["offerings"]["courses"]
    mapped = bundle["skills"]["course_skills"]["map"]
    # New AY2026-27 courses are in the skill map and carry official titles.
    for code in ("IE4422", "EE6316", "EE6311", "EE2005", "IE2104"):
        assert code in offered and code in mapped
    idx = skill_index("ntu", "eee", "ay2025-26")
    out = rank_jobs(idx, ["IE4422"], [], max_years=None)
    assert "nlp" in out["profile"]["skills"]
    # Every mapped course is either offered or explicitly recorded as not listed.
    not_listed = {c["code"] for c in bundle["offerings"]["not_listed_either_year"]}
    assert {c for c in mapped if c not in offered} <= not_listed | {"EE3279"}


def test_ay2026_27_cohort_has_skills_and_offerings():
    from app.jobmatch_service import skill_index

    idx = skill_index("ntu", "eee", "ay2026-27")
    out = rank_jobs(idx, ["IE4422", "EE2005"], [], max_years=None)
    assert {"nlp", "power-systems"} <= set(out["profile"]["skills"])
