// Run: node --test  (from apps/explorer)
// Parity: the browser matcher must produce exactly what the Python engine does
// on the shared fixture + golden file in services/engine/tests/fixtures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, rankJobs, planForRole, parseCourses, demandedSkills } from "./jobmatch.ts";

const fx = (f) => JSON.parse(readFileSync(new URL(`../../../services/engine/tests/fixtures/${f}`, import.meta.url)));
const rb = JSON.parse(readFileSync(new URL("../public/rulebook.json", import.meta.url)));
const cohort = rb.cohorts["ntu/eee/ay2025-26"];
const jobs = fx("mcf_jobs_sample.json").results;
const golden = fx("jobmatch_golden.json");

const specs = cohort.specializations.specializations;
const electives = new Set([
  ...cohort.specializations.year3_major_prescribed_electives.list.map((c) => c.code),
  ...specs.flatMap((s) => [...s.design_electives, ...s.technical_electives].map((c) => c.code)),
]);
const index = buildIndex(cohort.skills);

test("rank matches the Python engine", () => {
  const out = rankJobs(index, golden.courses, jobs);
  const got = out.results.map((r) => ({ uuid: r.uuid, score: r.score, matched: r.matched.map((m) => m.skill), gaps: r.gaps.map((g) => g.skill) }));
  assert.deepEqual(got, golden.rank);
});

test("role plan matches the Python engine", () => {
  const p = planForRole(index, jobs, golden.plan_taken, specs, 6, electives);
  assert.deepEqual(p.suggestedCourses.map((c) => c.code), golden.plan_courses);
  assert.deepEqual(p.specializations.map((s) => s.slug), golden.plan_specs);
});

test("noisy MCF tag 'Boost C++' does not invent a software skill", () => {
  const d = demandedSkills(index, jobs[0]);
  assert.ok("power-electronics" in d);
  assert.ok(!("software-eng" in d));
});

test("parseCourses pulls codes out of pasted text", () => {
  assert.deepEqual(parseCourses("ee4532 Power Electronics A-, EE3015; IE3102\nEE4532"), ["EE4532", "EE3015", "IE3102"]);
});

test("effectiveYears matches the engine's cases", async () => {
  const { effectiveYears } = await import("./jobmatch.ts");
  const cases = [
    ["min. 8 years’ experience in the same industry", 1, 8],
    ["3+ years of experience designing converters", 2, 3],
    ["Experience: 2-4 years", 0, 2],
    ["more than 100 years in existence", 1, 1],
    ["fresh graduates welcome", null, null],
  ];
  for (const [d, f, e] of cases) assert.equal(effectiveYears({ description: d, minimumYearsExperience: f }), e, d);
});

test("reposted duplicates are collapsed", () => {
  const dup = { ...jobs[1], uuid: "repost-of-0002" };
  assert.equal(rankJobs(index, golden.courses, [...jobs, dup]).results.length, jobs.length);
});
