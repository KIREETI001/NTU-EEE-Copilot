"""AY2026-27 cohort: loads through the same engine, and stays honest about
what was re-verified. Created 2026-12-08 as a copy-forward of ay2025-26.
"""
from __future__ import annotations

import pytest

from app.engine import simulate_fgo
from app.models import Category
from app.rulebook import list_cohorts, load_cohort
from conftest import make_course

COHORT = ("ntu", "eee", "ay2026-27")


@pytest.fixture(scope="module")
def b26() -> dict:
    return load_cohort(*COHORT)


def _confidences(node):
    if isinstance(node, dict):
        for k, v in node.items():
            if (k == "confidence" or k.endswith("_confidence")) and isinstance(v, str):
                yield v
            else:
                yield from _confidences(v)
    elif isinstance(node, list):
        for v in node:
            yield from _confidences(v)


def test_cohort_is_discovered():
    assert {"university": "ntu", "programme": "eee", "cohort": "ay2026-27"} in list_cohorts()


def test_meta_does_not_claim_review(b26):
    status = b26["meta"]["status"]
    assert status["overall_confidence"] == "unverified"
    assert status["last_full_review"] is None


@pytest.mark.parametrize("section", ["specializations"])
def test_carried_over_files_claim_nothing_verified(b26, section):
    # Copied from ay2025-26 and not re-checked: no field may say "verified".
    assert "verified" not in set(_confidences(b26[section]))


def test_handbook_values(b26):
    g = b26["grading"]
    assert g["fgo"]["quota"]["total_au"] == 24
    assert g["fgo"]["quota"]["subcap_au"] == 12
    assert g["gpa_scale"]["grades"]["A-"] == 4.50
    assert [c["min_cgpa"] for c in g["honours"]["classes"]] == [4.50, 4.00, 3.50, 3.00, 2.00]
    assert b26["degree"]["letter_graded_floor_au"]["value"] == 69
    assert g["freshmen_gpa_exemption"]["applies"] is False


def test_fgo_engine_runs_on_new_cohort(b26):
    g = b26["grading"]
    courses = [make_course("EE4080", 8, "B", Category.FYP), make_course("X2", 3, "A", Category.BDE)]
    sim = simulate_fgo(courses, ["EE4080"], g["gpa_scale"], g["fgo"])
    assert any("EE4080" in x and "INELIGIBLE" in x for x in sim.blocked)
    assert any("IRREVOCABLE" in w.upper() for w in sim.warnings)
