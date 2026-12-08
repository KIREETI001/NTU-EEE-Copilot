"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  buildIndex,
  parseCourses,
  planForRole,
  rankJobs,
  type McfJob,
  type SkillDoc,
  type SpecLike,
} from "@/lib/jobmatch";

export interface CourseGroup {
  label: string;
  codes: string[];
}

type Mode = "match" | "plan";

const STARTERS = [
  "power electronics engineer",
  "embedded software engineer",
  "process engineer",
  "rf engineer",
  "machine learning engineer",
  "control engineer",
];

async function fetchJobs(queries: string[]): Promise<{ jobs: McfJob[]; errors: string[] }> {
  const errors: string[] = [];
  const seen = new Set<string>();
  const jobs: McfJob[] = [];
  await Promise.all(
    queries.map(async (q) => {
      try {
        const r = await fetch(`/api/jobs?q=${encodeURIComponent(q)}`);
        const body = await r.json();
        if (!r.ok) {
          errors.push(`"${q}": ${body.detail ?? r.status}`);
          return;
        }
        if (!body.results.length) errors.push(`"${q}" returned no jobs. MyCareersFuture search is literal, so try shorter keywords.`);
        for (const j of body.results as McfJob[]) {
          const k = j.uuid ?? `${j.title}|${j.postedCompany?.name}`;
          if (!seen.has(k)) {
            seen.add(k);
            jobs.push(j);
          }
        }
      } catch {
        errors.push(`"${q}": network error`);
      }
    }),
  );
  return { jobs, errors };
}

export function JobsClient(props: {
  skillDoc: SkillDoc;
  courseTitles: Record<string, string>;
  groups: CourseGroup[];
  specializations: SpecLike[];
  electives: string[];
}) {
  const index = useMemo(() => buildIndex(props.skillDoc, props.courseTitles), [props.skillDoc, props.courseTitles]);
  const electives = useMemo(() => new Set(props.electives), [props.electives]);

  const [mode, setMode] = useState<Mode>("match");
  const [selected, setSelected] = useState<string[]>([]);
  const [paste, setPaste] = useState("");
  const [queries, setQueries] = useState("power electronics engineer, embedded engineer");
  const [freshOnly, setFreshOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [jobs, setJobs] = useState<McfJob[] | null>(null);

  const toggle = (c: string) => setSelected((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  const addPasted = () => {
    const codes = parseCourses(paste);
    setSelected((s) => [...new Set([...s, ...codes])]);
    setPaste("");
  };

  async function run() {
    const qs = queries.split(",").map((q) => q.trim()).filter(Boolean).slice(0, 5);
    if (!qs.length) return;
    setBusy(true);
    setErrors([]);
    const { jobs, errors } = await fetchJobs(qs);
    setJobs(jobs);
    setErrors(errors);
    setBusy(false);
  }

  const match = useMemo(
    () => (jobs && mode === "match" ? rankJobs(index, selected, jobs, freshOnly ? 2 : null, 25) : null),
    [jobs, mode, index, selected, freshOnly],
  );
  const plan = useMemo(
    () => (jobs && mode === "plan" ? planForRole(index, jobs, selected, props.specializations, 6, electives) : null),
    [jobs, mode, index, selected, props.specializations, electives],
  );

  const canRun = mode === "plan" || selected.length > 0;

  return (
    <div className="space-y-10">
      <div role="tablist" aria-label="Mode" className="inline-flex rounded-lg border border-line bg-surface p-1 text-[15px]">
        {(
          [
            ["match", "Match my courses to jobs"],
            ["plan", "Plan for a target role"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-md px-3 py-1.5 ${mode === m ? "bg-ember text-white" : "text-ash hover:text-bone"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <section aria-labelledby="courses-h">
        <h2 id="courses-h" className="font-serif text-[24px] font-medium">
          {mode === "match" ? "1. The courses you passed" : "1. Courses you already have (optional)"}
        </h2>
        <p className="mt-1 text-[15px] text-ash">
          Tap to select, or paste a list (codes are picked out of any text). {selected.length} selected.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            rows={2}
            placeholder="e.g. EE3015, EE4532, IE3102"
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-[15px]"
            aria-label="Paste course codes"
          />
          <button onClick={addPasted} className="shrink-0 rounded-md border border-line px-4 py-2 text-[15px] hover:bg-surface2">
            Add codes
          </button>
        </div>
        <div className="mt-4 space-y-3">
          {props.groups.map((g) => (
            <details key={g.label} className="rounded-lg border border-line bg-surface px-4 py-2" open={g.label === "Core"}>
              <summary className="cursor-pointer text-[15px] font-medium text-bone">
                {g.label} <span className="text-ash">({g.codes.filter((c) => selected.includes(c)).length}/{g.codes.length})</span>
              </summary>
              <div className="mt-2 flex flex-wrap gap-2 pb-2">
                {g.codes.map((c) => (
                  <button
                    key={c}
                    onClick={() => toggle(c)}
                    aria-pressed={selected.includes(c)}
                    title={props.courseTitles[c] ?? c}
                    className={`rounded-full border px-3 py-1 text-[14px] ${
                      selected.includes(c) ? "border-ember bg-ember/10 text-bone" : "border-line text-ash hover:text-bone"
                    }`}
                  >
                    {c}
                    {props.courseTitles[c] ? <span className="hidden sm:inline"> · {props.courseTitles[c]}</span> : null}
                  </button>
                ))}
              </div>
            </details>
          ))}
        </div>
        {selected.length > 0 && (
          <button onClick={() => setSelected([])} className="mt-3 text-[14px] text-ash underline">
            Clear selection
          </button>
        )}
      </section>

      <section aria-labelledby="search-h">
        <h2 id="search-h" className="font-serif text-[24px] font-medium">
          2. {mode === "match" ? "Which jobs to search" : "The role you want"}
        </h2>
        <p className="mt-1 text-[15px] text-ash">Comma-separated MyCareersFuture searches, up to 5. Short job titles work best.</p>
        <input
          value={queries}
          onChange={(e) => setQueries(e.target.value)}
          className="mt-3 w-full rounded-md border border-line bg-surface px-3 py-2 text-[15px]"
          aria-label="Job searches"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {STARTERS.map((s) => (
            <button key={s} onClick={() => setQueries(s)} className="rounded-full border border-line px-3 py-1 text-[13px] text-ash hover:text-bone">
              {s}
            </button>
          ))}
        </div>
        {mode === "match" && (
          <label className="mt-3 flex items-center gap-2 text-[15px] text-ash">
            <input type="checkbox" checked={freshOnly} onChange={(e) => setFreshOnly(e.target.checked)} />
            Push down jobs that ask for more than two years of experience
          </label>
        )}
        <button
          onClick={run}
          disabled={!canRun || busy}
          className="mt-4 rounded-md bg-ember px-5 py-2 text-[15px] font-medium text-white disabled:opacity-50"
        >
          {busy ? "Searching…" : mode === "match" ? "Find matching jobs" : "Show what this role needs"}
        </button>
        {!canRun && <p className="mt-2 text-[14px] text-ash">Select at least one course first.</p>}
        {errors.map((e) => (
          <p key={e} className="mt-2 text-[14px] text-warn">
            {e}
          </p>
        ))}
      </section>

      {match && <MatchResults match={match} total={jobs!.length} labels={props.skillDoc.skills.list} />}
      {plan && <PlanResults plan={plan} />}
    </div>
  );
}

function MatchResults({ match, total, labels }: { match: ReturnType<typeof rankJobs>; total: number; labels: { id: string; label: string }[] }) {
  const skills = Object.entries(match.profile.evidence);
  const label = (sid: string) => labels.find((l) => l.id === sid)?.label ?? sid;
  return (
    <section aria-labelledby="res-h" className="space-y-6">
      <div className="border-b-2 border-bone pb-3">
        <h2 id="res-h" className="font-serif text-[28px] font-medium">
          {match.results.length} best matches from {total} jobs
        </h2>
        <p className="mt-1 text-[15px] text-ash">
          Skills your courses back up: {skills.length ? skills.map(([sid]) => label(sid)).join(", ") : "none yet"}.
          {match.profile.unmapped.length > 0 && ` Not in the skills map yet: ${match.profile.unmapped.join(", ")}.`}
        </p>
      </div>

      {match.recurring.length > 0 && (
        <div className="rounded-lg border border-line bg-surface p-4">
          <h3 className="text-[16px] font-medium text-bone">Gaps that keep coming up</h3>
          <ul className="mt-2 space-y-1 text-[15px] text-ash">
            {match.recurring.map((g) => (
              <li key={g.skill}>
                <span className="text-bone">{g.label}</span> in {g.jobs} of your top jobs
                {g.taughtBy.length > 0 && <> · taught in {g.taughtBy.slice(0, 4).join(", ")}</>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol className="space-y-4">
        {match.results.map((r, i) => (
          <li key={r.uuid ?? i} className="rounded-lg border border-line bg-surface p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[17px] font-medium text-bone">
                {r.url ? (
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    {r.title}
                  </a>
                ) : (
                  r.title
                )}
              </h3>
              <span className="tabular-nums text-[15px] text-ash">{Math.round(r.score * 100)}% fit</span>
            </div>
            <p className="text-[14px] text-ash">
              {r.company}
              {r.salaryMin ? ` · S$${r.salaryMin.toLocaleString()}–${(r.salaryMax ?? r.salaryMin).toLocaleString()}` : ""}
              {typeof r.minYears === "number" && r.minYears > 0 ? ` · asks ${r.minYears}+ yrs` : ""}
              {r.tooSenior && <span className="text-warn"> · likely too senior for a fresh grad</span>}
            </p>
            {r.matched.length > 0 && (
              <ul className="mt-3 space-y-1 text-[15px]">
                {r.matched.map((m) => (
                  <li key={m.skill} className="text-bone">
                    <span className="text-ok">✓</span> {m.resumeLine}
                  </li>
                ))}
              </ul>
            )}
            {r.gaps.length > 0 && (
              <ul className="mt-2 space-y-1 text-[15px] text-ash">
                {r.gaps.slice(0, 4).map((g) => (
                  <li key={g.skill}>
                    <span className="text-warn">–</span> {g.label}
                    {g.taughtBy.length > 0 && <> (taught in {g.taughtBy.slice(0, 3).join(", ")})</>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      <p className="text-[14px] text-ash">
        The fit score is the share of what the ad asks for that a course backs up. It ignores your grades, projects and
        internships, so treat it as a lead, not a verdict.
      </p>
    </section>
  );
}

function PlanResults({ plan }: { plan: ReturnType<typeof planForRole> }) {
  return (
    <section aria-labelledby="plan-h" className="space-y-8">
      <div className="border-b-2 border-bone pb-3">
        <h2 id="plan-h" className="font-serif text-[28px] font-medium">What {plan.postings} live ads for this role ask for</h2>
      </div>
      <table className="w-full text-[15px]">
        <thead>
          <tr className="text-left text-ash">
            <th className="py-1 font-normal">Skill</th>
            <th className="py-1 font-normal">Share of ads</th>
            <th className="py-1 font-normal">You</th>
          </tr>
        </thead>
        <tbody>
          {plan.skills.slice(0, 12).map((s) => (
            <tr key={s.skill} className="border-t border-line">
              <td className="py-1.5 text-bone">{s.label}</td>
              <td className="py-1.5 tabular-nums">{Math.round(s.share * 100)}%</td>
              <td className="py-1.5">{s.have ? <span className="text-ok">{s.courses.join(", ")}</span> : <span className="text-warn">gap</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div>
        <h3 className="font-serif text-[22px] font-medium">Electives that close the most gaps</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[15px]">
          {plan.suggestedCourses.map((c) => (
            <li key={c.code}>
              <span className="text-bone">
                {c.code} {c.title}
              </span>{" "}
              <span className="text-ash">adds {c.adds.join(", ")}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-[14px] text-ash">Check prerequisites and semester availability on the specialization pages.</p>
      </div>

      <div>
        <h3 className="font-serif text-[22px] font-medium">Specializations by how much of this role they cover</h3>
        <ul className="mt-2 space-y-1 text-[15px]">
          {plan.specializations.slice(0, 4).map((s) => (
            <li key={s.slug}>
              <span className="tabular-nums text-ash">{Math.round(s.coverage * 100)}%</span>{" "}
              <Link href={`/specializations/${s.slug}`} className="text-bone underline">
                {s.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
