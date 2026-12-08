// =============================================================================
// GET /api/jobs?q=power+electronics+engineer
//
// Thin proxy to MyCareersFuture's public job search, because the browser can't
// call it cross-origin. PRIVACY: only the search keywords arrive here. The
// student's course list stays in the browser, and matching runs there
// (lib/jobmatch.ts). Nothing is logged or stored.
//
// The response is trimmed to the fields the matcher reads, and cached for
// 30 minutes per query so a burst of students doesn't hammer MCF.
// =============================================================================
const MCF = "https://api.mycareersfuture.gov.sg/v2/jobs";
const TIMEOUT_MS = 15_000;

export const runtime = "nodejs";

function json(status: number, body: unknown, cache = "no-store"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache },
  });
}

type Raw = Record<string, any>;

function trim(j: Raw) {
  return {
    uuid: j.uuid,
    title: j.title,
    description: typeof j.description === "string" ? j.description.slice(0, 8000) : "",
    minimumYearsExperience: j.minimumYearsExperience ?? null,
    skills: Array.isArray(j.skills) ? j.skills.map((s: Raw) => ({ skill: s?.skill })) : [],
    postedCompany: { name: j.postedCompany?.name ?? null },
    salary: { minimum: j.salary?.minimum ?? null, maximum: j.salary?.maximum ?? null },
    metadata: { jobDetailsUrl: j.metadata?.jobDetailsUrl ?? null, newPostingDate: j.metadata?.newPostingDate ?? null },
  };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 80 || !/^[\p{L}\p{N} +#./&-]+$/u.test(q)) {
    return json(400, { detail: "q must be 2-80 characters of plain keywords" });
  }
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 100);
  const upstream = `${MCF}?${new URLSearchParams({ search: q, limit: String(limit), page: "0" })}`;

  // Offline demo / dev only: serve a saved MCF response instead of calling out.
  const fixture = process.env.NODE_ENV !== "production" ? process.env.JOBS_FIXTURE_FILE : undefined;
  if (fixture) {
    const { readFile } = await import("node:fs/promises");
    const data = JSON.parse(await readFile(fixture, "utf8")) as Raw;
    return json(200, { query: q, total: data.results.length, results: data.results.map(trim), fixture: true });
  }

  try {
    const res = await fetch(upstream, {
      headers: { accept: "application/json", "user-agent": "ntu-eee-copilot-explorer/0.1" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: 1800 },
    });
    if (!res.ok) return json(502, { detail: `MyCareersFuture answered ${res.status}` });
    const data = (await res.json()) as Raw;
    const results = Array.isArray(data.results) ? data.results.map(trim) : [];
    return json(200, { query: q, total: data.total ?? results.length, results }, "public, max-age=600, s-maxage=1800");
  } catch {
    return json(502, { detail: "MyCareersFuture is unreachable right now. Try again shortly." });
  }
}
