import type { Metadata } from "next";
import { ConfidenceBadge } from "@/components/ConfidenceBadge";
import { getDegree, getOfferings, getSkills, getSpecializations, getYear3Mpes, type Confidence } from "@/lib/rulebook";
import { JobsClient, type CourseGroup } from "./JobsClient";

export const metadata: Metadata = {
  title: "Jobs that fit your courses · EEE Co-Pilot",
  description:
    "Rank live MyCareersFuture jobs by how much of each ad your NTU EEE courses can back up, or see which electives a target role needs.",
};

export default function JobsPage() {
  const skills = getSkills();
  const specs = getSpecializations();
  const mpes = getYear3Mpes();
  const offerings = getOfferings();

  const titles: Record<string, string> = {};
  for (const c of mpes) titles[c.code] = c.title;
  for (const s of specs) for (const c of [...s.design_electives, ...s.technical_electives]) titles[c.code] = c.title;
  const electiveCodes = new Set(Object.keys(titles));
  // Core course titles live in degree.yaml as "Analog Electronics (EE2102)".
  const coreCodes = new Set<string>();
  for (const m of JSON.stringify(getDegree()).matchAll(/"([^"(]+?) \(([A-Z]{2}\d{4})[ ,)]/g)) {
    titles[m[2]] ??= m[1];
    if (!electiveCodes.has(m[2])) coreCodes.add(m[2]);
  }
  // Official titles from NTU's Content of Courses win.
  for (const [code, c] of Object.entries(offerings?.courses ?? {})) titles[code] = c.title;

  const mapped = new Set(Object.keys(skills.course_skills.map));
  const checked = (skills.course_skills.outline_checked ?? []).filter((c) => mapped.has(c)).length;
  const groups: CourseGroup[] = [
    { label: "Core", codes: [...mapped].filter((c) => coreCodes.has(c)).sort() },
    { label: "Year 3 major prescribed electives", codes: mpes.map((c) => c.code) },
    ...specs.map((s) => ({
      label: s.name,
      codes: [...s.design_electives, ...s.technical_electives].map((c) => c.code).filter((c) => !mpes.some((m) => m.code === c)),
    })),
  ];
  // Mapped courses that are neither core nor a listed elective, e.g. new AY2026-27 courses.
  const other = [...mapped].filter((c) => !coreCodes.has(c) && !electiveCodes.has(c)).sort();
  if (other.length) groups.push({ label: "Other EEE courses (not on a specialization list)", codes: other });


  return (
    <div>
      <header className="mb-10 max-w-[62ch]">
        <h1 className="font-serif text-[36px] font-medium leading-tight text-bone sm:text-[44px]">
          Jobs that fit the courses you actually took
        </h1>
        <p className="mt-4 text-[17px] leading-relaxed text-ash">
          Pick your courses, search MyCareersFuture, and see each live job ranked by how much of the ad a specific
          course backs up. Each match comes with the course you can cite and the skills you are missing. Or start
          from a role and see which electives and specialization close the gap.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-[14px] text-ash">
          <span>Course-to-skill map</span>
          <ConfidenceBadge level={(skills.skills.confidence ?? "unverified") as Confidence} />
          <span>
            {checked} of {mapped.size} courses checked against NTU&apos;s official course outlines
            {skills.course_skills.outline_checked_on ? ` (${skills.course_skills.outline_checked_on})` : ""}. The skill labels
            are our reading of those outlines, not an NTU or SkillsFuture mapping.
          </span>
        </div>
        {offerings && (
          <p className="mt-3 text-[14px] text-ash">
            Course titles and offerings come from NTU&apos;s{" "}
            <a className="underline" href={offerings.source}>
              Content of Courses
            </a>{" "}
            (checked {offerings.fetched_on}, AY2025-26 and AY2026-27).
          </p>
        )}
        <p className="mt-3 text-[14px] text-ash">
          Your course list never leaves this browser. Only the search words go to MyCareersFuture. Grades are not
          needed.
        </p>
      </header>

      <JobsClient
        skillDoc={skills}
        courseTitles={titles}
        groups={groups}
        specializations={specs}
        electives={[...electiveCodes]}
      />
    </div>
  );
}
