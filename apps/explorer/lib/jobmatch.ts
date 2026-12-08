// Course-evidenced job matching, browser side. A line-for-line port of
// services/engine/app/engine/jobmatch.py so the student's course list never
// leaves the browser: the server only ever sees the search keywords.
// Parity with the Python engine is pinned by lib/jobmatch.test.mjs, which runs
// both against the same fixture. Change one, change the other.
//
// Keep this file free of path aliases and non-erasable TS so `node --test` can
// import it directly.

export interface SkillDoc {
  skills: { confidence?: string; list: { id: string; label: string; aliases?: string[] }[] };
  course_skills: { confidence?: string; map: Record<string, string[]> };
}

export interface McfJob {
  uuid?: string;
  title?: string;
  description?: string;
  minimumYearsExperience?: number | null;
  skills?: { skill?: string }[];
  postedCompany?: { name?: string } | null;
  salary?: { minimum?: number | null; maximum?: number | null } | null;
  metadata?: { jobDetailsUrl?: string | null } | null;
}

export interface SkillIndex {
  skills: Map<string, { id: string; label: string; patterns: RegExp[] }>;
  courseSkills: Record<string, string[]>;
  courseTitles: Record<string, string>;
  confidence: string;
}

const W_TITLE = 3.0;
const W_TAG = 1.5;
const W_BODY = 1.0;
// An ad where we recognise only one or two skills shouldn't score 100%.
const UNDERSTOOD_FLOOR = 6.0;
// "min. 8 years' experience", "3+ years of experience", "experience of 5 years".
const YEARS_RE =
  /(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)\b[^.]{0,40}?experience|experience[^.]{0,30}?(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)\b/g;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const aliasPattern = (a: string) => new RegExp(`(?<![a-z0-9])${escapeRe(a.toLowerCase())}(?![a-z0-9])`);

export function buildIndex(doc: SkillDoc, courseTitles: Record<string, string> = {}): SkillIndex {
  const skills = new Map<string, { id: string; label: string; patterns: RegExp[] }>();
  for (const s of doc.skills.list) {
    skills.set(s.id, {
      id: s.id,
      label: s.label,
      patterns: (s.aliases ?? []).filter((a) => a.trim().length >= 3).map(aliasPattern),
    });
  }
  const courseSkills: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(doc.course_skills.map)) courseSkills[k.toUpperCase()] = [...v];
  const unknown = new Set(Object.values(courseSkills).flat().filter((id) => !skills.has(id)));
  if (unknown.size) throw new Error(`skills map references undeclared skills: ${[...unknown].sort()}`);
  return { skills, courseSkills, courseTitles, confidence: doc.skills.confidence ?? "unverified" };
}

export function teaches(index: SkillIndex, skillId: string): string[] {
  return Object.keys(index.courseSkills).filter((c) => index.courseSkills[c].includes(skillId)).sort();
}

export function parseCourses(text: string): string[] {
  return [...new Set((text.toUpperCase().match(/[A-Z]{2}\d{4}[A-Z]?/g) ?? []))];
}

export function profileFromCourses(index: SkillIndex, courses: string[]) {
  const evidence: Record<string, string[]> = {};
  const unmapped = new Set<string>();
  for (const raw of courses) {
    const code = raw.trim().toUpperCase();
    if (!code) continue;
    const ids = index.courseSkills[code];
    if (!ids) {
      unmapped.add(code);
      continue;
    }
    for (const sid of ids) {
      evidence[sid] ??= [];
      if (!evidence[sid].includes(code)) evidence[sid].push(code);
    }
  }
  return { evidence, unmapped: [...unmapped].sort() };
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'");
const plain = (t?: string | null) => decode((t ?? "").replace(/<[^>]+>/g, " ")).toLowerCase();

export function effectiveYears(job: McfJob): number | null {
  const field = typeof job.minimumYearsExperience === "number" ? job.minimumYearsExperience : null;
  const found = [...plain(job.description).matchAll(YEARS_RE)].map((m) => Number(m[1] ?? m[2])).filter((y) => y <= 25);
  const vals = [field, found.length ? Math.min(...found) : null].filter((v): v is number => v !== null);
  return vals.length ? Math.max(...vals) : null;
}

export function dedupeJobs(jobs: McfJob[]): McfJob[] {
  const seen = new Set<string>();
  return jobs.filter((j) => {
    const k = JSON.stringify([
      (j.title ?? "").toLowerCase().split(/\s+/).filter(Boolean).join(" "),
      (j.postedCompany?.name ?? "").trim().toLowerCase(),
      j.salary?.minimum ?? null,
    ]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function demandedSkills(index: SkillIndex, job: McfJob): Record<string, number> {
  const title = plain(job.title);
  const body = plain(job.description);
  const tags = (job.skills ?? []).map((t) => plain(t.skill)).join(" | ");
  const out: Record<string, number> = {};
  for (const [sid, s] of index.skills) {
    let w = 0;
    if (s.patterns.some((p) => p.test(title))) w += W_TITLE;
    if (s.patterns.some((p) => p.test(tags))) w += W_TAG;
    if (s.patterns.some((p) => p.test(body))) w += W_BODY;
    if (w) out[sid] = w;
  }
  return out;
}

export interface MatchedSkill { skill: string; label: string; weight: number; courses: string[]; resumeLine: string }
export interface GapSkill { skill: string; label: string; weight: number; taughtBy: string[] }
export interface ScoredJob {
  uuid?: string;
  title?: string;
  company?: string;
  url?: string | null;
  minYears?: number | null;
  tooSenior: boolean;
  salaryMin?: number | null;
  salaryMax?: number | null;
  score: number;
  coverage: number;
  matched: MatchedSkill[];
  gaps: GapSkill[];
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export function scoreJob(
  index: SkillIndex,
  profile: { evidence: Record<string, string[]> },
  job: McfJob,
  maxYears: number | null = 2,
): ScoredJob {
  const demand = demandedSkills(index, job);
  const total = Object.values(demand).reduce((a, b) => a + b, 0);
  const matched: MatchedSkill[] = [];
  const gaps: GapSkill[] = [];
  for (const [sid, w] of Object.entries(demand).sort((a, b) => b[1] - a[1])) {
    const label = index.skills.get(sid)!.label;
    const courses = profile.evidence[sid];
    if (courses) {
      matched.push({
        skill: sid, label, weight: w, courses,
        resumeLine: `${label}: ` + courses.map((c) => (index.courseTitles[c] ? `${c} ${index.courseTitles[c]}` : c)).join("; "),
      });
    } else {
      gaps.push({ skill: sid, label, weight: w, taughtBy: teaches(index, sid) });
    }
  }
  const have = matched.reduce((a, m) => a + m.weight, 0);
  const coverage = total ? have / total : 0;
  const years = effectiveYears(job);
  const tooSenior = maxYears !== null && years !== null && years > maxYears;
  const score = (have / Math.max(total, UNDERSTOOD_FLOOR)) * (tooSenior ? 0.35 : 1);
  return {
    uuid: job.uuid,
    title: job.title,
    company: job.postedCompany?.name,
    url: job.metadata?.jobDetailsUrl,
    minYears: years,
    tooSenior,
    salaryMin: job.salary?.minimum,
    salaryMax: job.salary?.maximum,
    score: round3(score),
    coverage: round3(coverage),
    matched,
    gaps,
  };
}

export function rankJobs(index: SkillIndex, courses: string[], jobs: McfJob[], maxYears: number | null = 2, limit = 20) {
  const profile = profileFromCourses(index, courses);
  const scored = dedupeJobs(jobs).map((j) => scoreJob(index, profile, j, maxYears));
  scored.sort((a, b) => b.score - a.score || (a.minYears ?? 0) - (b.minYears ?? 0));
  const top = scored.slice(0, limit);
  const counts: Record<string, number> = {};
  for (const r of top) for (const g of r.gaps) counts[g.skill] = (counts[g.skill] ?? 0) + 1;
  const taken = new Set(courses.map((c) => c.toUpperCase()));
  const recurring = Object.entries(counts)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([sid, n]) => ({
      skill: sid, label: index.skills.get(sid)!.label, jobs: n,
      taughtBy: teaches(index, sid).filter((c) => !taken.has(c)),
    }));
  return { profile, results: top, recurring };
}

export interface SpecLike {
  slug: string;
  name: string;
  confidence?: string;
  design_electives?: { code: string }[];
  technical_electives?: { code: string }[];
}

export function planForRole(
  index: SkillIndex,
  jobs: McfJob[],
  taken: string[] = [],
  specializations: SpecLike[] = [],
  maxCourses = 6,
  suggestable?: Set<string>,
) {
  const takenSet = new Set(taken.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const have = profileFromCourses(index, [...takenSet]).evidence;
  const unique = dedupeJobs(jobs);
  const n = unique.length;
  const freq: Record<string, number> = {};
  for (const j of unique) for (const sid of Object.keys(demandedSkills(index, j))) freq[sid] = (freq[sid] ?? 0) + 1;
  const demand: Record<string, number> = {};
  if (n) for (const [sid, c] of Object.entries(freq)) demand[sid] = c / n;

  const skills = Object.entries(demand)
    .sort((a, b) => b[1] - a[1])
    .map(([sid, s]) => ({ skill: sid, label: index.skills.get(sid)!.label, share: round3(s), have: sid in have, courses: have[sid] ?? [] }));

  const uncovered: Record<string, number> = Object.fromEntries(Object.entries(demand).filter(([sid]) => !(sid in have)));
  const pool = suggestable ?? new Set(Object.keys(index.courseSkills));
  const candidates = new Set(Object.keys(index.courseSkills).filter((c) => pool.has(c) && !takenSet.has(c)));
  const picks: { code: string; title?: string; adds: string[]; gain: number }[] = [];
  while (Object.keys(uncovered).length && picks.length < maxCourses) {
    let best: string | null = null;
    let gain = 0;
    for (const c of [...candidates].sort()) {
      const g = index.courseSkills[c].reduce((a, sid) => a + (uncovered[sid] ?? 0), 0);
      if (g > gain + 1e-9) {
        best = c;
        gain = g;
      }
    }
    if (!best || gain < 0.05) break;
    const covers = index.courseSkills[best].filter((sid) => sid in uncovered);
    picks.push({ code: best, title: index.courseTitles[best], adds: covers.map((s) => index.skills.get(s)!.label), gain: round3(gain) });
    for (const sid of covers) delete uncovered[sid];
    candidates.delete(best);
  }

  const totalDemand = Object.values(demand).reduce((a, b) => a + b, 0) || 1;
  const specs = specializations
    .map((sp) => {
      const codes = [...(sp.design_electives ?? []), ...(sp.technical_electives ?? [])].map((c) => c.code);
      const sids = new Set(codes.flatMap((c) => index.courseSkills[c] ?? []));
      const cover = [...sids].reduce((a, sid) => a + (demand[sid] ?? 0), 0);
      return { slug: sp.slug, name: sp.name, coverage: round3(cover / totalDemand), confidence: sp.confidence };
    })
    .sort((a, b) => b.coverage - a.coverage);

  return { postings: n, skills, suggestedCourses: picks, specializations: specs };
}
