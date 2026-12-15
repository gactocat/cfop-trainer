// The server's side of the admin console's reports (/api/reports, a
// web-only route; see docs/reports.md). The daily analytics reports and the
// release pages live in a private GitHub repository, read here
// only, with a token the deployment holds (REPORTS_GITHUB_TOKEN,
// server-only). Neither the token nor a URL of the repository's contents
// ever reaches a client: a developer's browser gets the JSON (and an older
// report's HTML) through this route. Nothing is written: a developer's
// comment on a report is a developer note (developer mode's pen).
//
//   GET  /api/reports                  the daily reports, newest first
//   GET  /api/reports?date=D           one day: its content (or HTML), its
//                                      proposals and the days before and after
//   GET  /api/reports?releases=1       the releases, newest first
//   GET  /api/reports?release=SLUG     one release: its content (or HTML)
//   GET  /api/reports?image=PATH       a release's image (releases/<slug>/
//                                      <name>.png, .jpg or .webp)
//
// Only a signed-in developer may ask (developer-check.ts). Without the token
// every answer is `{ ok: true, configured: false }`, which the screen shows
// as not set up yet.
//
// Framework-free, with fetch and the settings passed in, so
// scripts/verify-reports.mts can drive it with a fake GitHub.

import { checkDeveloper } from '@/lib/dev-mode/developer-check';
import {
  isVersion2, readProposalText, readReleaseContent, readReportContent, RELEASE_IMAGE, text,
  type EffectStatus, type ProposalText, type ReleaseContent, type ReportContent,
} from './report-content';

export interface ReportsHandlerOptions {
  supabaseUrl?: string;
  supabaseKey?: string;
  githubToken?: string;
  /** owner/name; gactocat/cfop-reports by default. */
  repository?: string;
  /** GitHub's REST API; another only in the checks and under `next dev`. */
  githubApi?: string;
  fetcher?: typeof fetch;
}

export interface ReportSummary {
  date: string;
  summary: string;
}

export interface ReportProposal {
  id: string;
  title: string;
  /** Why and what, from a version 2 report; null from an older one. */
  text: ProposalText | null;
}

export interface ReleaseSummary {
  slug: string;
  title: string;
  /** YYYY-MM-DD, or '' when its file does not say. */
  released: string;
  size: 'small' | 'large';
  summary: string;
  /** Its effect's status, for a release that has one. */
  status: EffectStatus | null;
}

export interface ReleaseDetail extends ReleaseSummary {
  /** The page as data (version 2), drawn by the app; null for an older page, shown as its HTML. */
  content: ReleaseContent | null;
  html: string | null;
}

export interface ReportDay {
  date: string;
  generated_at: string | null;
  summary: string;
  proposals: ReportProposal[];
  /** The report as data (version 2), drawn by the app; null for an older report, shown as its HTML. */
  content: ReportContent | null;
  /** Of `content`'s effects, the slugs that have a release page. */
  linked: string[];
  html: string | null;
  /** The days before and after with a report, if any. */
  previous: string | null;
  next: string | null;
}

export const REPORTS_REPOSITORY = 'gactocat/cfop-reports';
const LIST_MAX = 120;
const TIMEOUT_MS = 10000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PROPOSAL_ID = /^(\d{4}-\d{2}-\d{2})-[A-Za-z0-9_]{1,64}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const REPORT_JSON = /^reports\/(\d{4}-\d{2}-\d{2})\.json$/;
const RELEASE_JSON = /^releases\/([^/]+)\.json$/;
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/** An image larger than this is not passed on. */
const IMAGE_MAX = 8 * 1024 * 1024;

class GitHubError extends Error {
  constructor(status: number) { super(`GitHub ${status}`); }
}

function readReportJson(raw: string, date: string) {
  const parsed = JSON.parse(raw) as Record<string, unknown> | null;
  const proposals = Array.isArray(parsed?.proposals) ? parsed.proposals : [];
  const version2 = isVersion2(parsed);
  return {
    summary: text(parsed?.summary, 500),
    generated_at: typeof parsed?.generated_at === 'string' ? parsed.generated_at : null,
    content: version2 ? readReportContent(parsed) : null,
    proposals: proposals.flatMap((item: Record<string, unknown> | null): ReportProposal[] => {
      const id = item?.id;
      if (typeof id !== 'string' || PROPOSAL_ID.exec(id)?.[1] !== date) return [];
      return [{ id, title: text(item?.title, 500), text: version2 ? readProposalText(item) : null }];
    }),
  };
}

function readReleaseJson(parsed: Record<string, unknown> | null, slug: string): { summary: ReleaseSummary; content: ReleaseContent | null } {
  const content = isVersion2(parsed) ? readReleaseContent(parsed, slug) : null;
  return {
    summary: {
      slug,
      title: text(parsed?.title, 300) || slug,
      released: typeof parsed?.released === 'string' && DATE.test(parsed.released) ? parsed.released : '',
      size: parsed?.size === 'large' ? 'large' : 'small',
      summary: text(parsed?.summary, 500),
      status: content?.effect?.status ?? null,
    },
    content,
  };
}

/** Newest released first. */
export const sortReleases = <T extends Pick<ReleaseSummary, 'released' | 'slug'>>(releases: T[]) => [...releases].sort(
  (a, b) => b.released.localeCompare(a.released) || a.slug.localeCompare(b.slug),
);

export function createReportsHandler(options: ReportsHandlerOptions) {
  const fetcher = options.fetcher ?? fetch;
  const api = (options.githubApi ?? 'https://api.github.com').replace(/\/+$/, '');
  const repository = options.repository ?? REPORTS_REPOSITORY;

  const github = (path: string, raw = false): Promise<Response> => fetcher(`${api}/repos/${repository}${path}`, {
    headers: {
      Authorization: `Bearer ${options.githubToken}`,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'cfop-trainer-reports',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const contentsPath = (path: string) => `/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  /** A file's text, or null when there is none. */
  const file = async (path: string): Promise<string | null> => {
    const response = await github(contentsPath(path), true);
    if (response.status === 404) return null;
    if (!response.ok) throw new GitHubError(response.status);
    return response.text();
  };
  /** Every file's path on the default branch, in one request. */
  const paths = async (): Promise<string[]> => {
    const response = await github('/git/trees/HEAD?recursive=1');
    // An empty repository has no HEAD yet.
    if (response.status === 404 || response.status === 409) return [];
    if (!response.ok) throw new GitHubError(response.status);
    const { tree } = (await response.json()) as { tree?: { path?: unknown; type?: unknown }[] };
    return (tree ?? []).flatMap((entry) => (entry.type === 'blob' && typeof entry.path === 'string' ? [entry.path] : []));
  };
  const reportDates = (all: string[]) => all.flatMap((path) => REPORT_JSON.exec(path)?.[1] ?? []).sort().reverse();
  const releaseSlugs = (all: string[]) => all.flatMap((path) => {
    const slug = RELEASE_JSON.exec(path)?.[1];
    return slug && SLUG.test(slug) ? [slug] : [];
  });
  const releaseFile = async (slug: string) => {
    const raw = await file(`releases/${slug}.json`);
    if (raw === null) return null;
    try { return readReleaseJson(JSON.parse(raw) as Record<string, unknown> | null, slug); } catch { return null; }
  };

  const list = async (): Promise<ReportSummary[]> => {
    const dates = reportDates(await paths()).slice(0, LIST_MAX);
    return Promise.all(dates.map(async (date) => {
      const raw = await file(`reports/${date}.json`);
      let summary = '';
      try { summary = raw ? readReportJson(raw, date).summary : ''; } catch { /* shown without one */ }
      return { date, summary };
    }));
  };

  const day = async (date: string): Promise<ReportDay | null> => {
    const all = await paths();
    const dates = reportDates(all);
    const index = dates.indexOf(date);
    if (index < 0) return null;
    const raw = await file(`reports/${date}.json`);
    if (raw === null) return null;
    const report = readReportJson(raw, date);
    const known = new Set(releaseSlugs(all));
    const linked = [...new Set((report.content?.effects ?? []).map((effect) => effect.slug).filter((slug) => known.has(slug)))];
    // A version 2 report is drawn from its data; its HTML, if any, is not read.
    const html = !report.content && all.includes(`reports/${date}.html`) ? await file(`reports/${date}.html`) : null;
    return {
      date, generated_at: report.generated_at, summary: report.summary, proposals: report.proposals,
      content: report.content, linked, html,
      // Newest first: the day before is after it in the list.
      previous: dates[index + 1] ?? null, next: dates[index - 1] ?? null,
    };
  };

  const releases = async (): Promise<ReleaseSummary[]> => {
    const read = await Promise.all(releaseSlugs(await paths()).map(releaseFile));
    return sortReleases(read.flatMap((item) => (item ? [item.summary] : []))).slice(0, LIST_MAX);
  };

  const releaseDetail = async (slug: string): Promise<ReleaseDetail | null> => {
    const all = await paths();
    if (!all.includes(`releases/${slug}.json`)) return null;
    const read = await releaseFile(slug);
    if (!read) return null;
    const html = !read.content && all.includes(`releases/${slug}.html`) ? await file(`releases/${slug}.html`) : null;
    return { ...read.summary, content: read.content, html };
  };

  /** A release's image as it is kept, with its type; null when there is none. */
  const image = async (path: string): Promise<Response | null> => {
    const response = await github(contentsPath(path), true);
    if (response.status === 404) return null;
    if (!response.ok) throw new GitHubError(response.status);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > IMAGE_MAX) throw new GitHubError(413);
    return new Response(bytes, {
      headers: {
        'Content-Type': IMAGE_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()],
        // A developer's own browser may keep it; nothing shared may.
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  };

  return async function handle(request: Request): Promise<Response> {
    const answer = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    if (request.method !== 'GET') return answer(405, { ok: false, reason: 'method' });
    try {
      const check = await checkDeveloper(request, { supabaseUrl: options.supabaseUrl, supabaseKey: options.supabaseKey, fetcher });
      if (!check.ok) return answer(check.status, { ok: false, reason: check.reason });
    } catch (error) {
      return answer(502, { ok: false, reason: error instanceof Error ? error.name : 'auth failed' });
    }
    if (!options.githubToken) return answer(200, { ok: true, configured: false });

    try {
      const query = new URL(request.url).searchParams;
      const date = query.get('date');
      const slug = query.get('release');
      const imagePath = query.get('image');
      if (date !== null) {
        if (!DATE.test(date)) return answer(400, { ok: false, reason: 'date' });
        const report = await day(date);
        return report ? answer(200, { ok: true, configured: true, report }) : answer(404, { ok: false, reason: 'report' });
      }
      if (slug !== null) {
        if (!SLUG.test(slug)) return answer(400, { ok: false, reason: 'release' });
        const detail = await releaseDetail(slug);
        return detail ? answer(200, { ok: true, configured: true, release: detail }) : answer(404, { ok: false, reason: 'release' });
      }
      if (imagePath !== null) {
        if (!RELEASE_IMAGE.test(imagePath)) return answer(400, { ok: false, reason: 'image' });
        return (await image(imagePath)) ?? answer(404, { ok: false, reason: 'image' });
      }
      if (query.has('releases')) return answer(200, { ok: true, configured: true, releases: await releases() });
      return answer(200, { ok: true, configured: true, reports: await list() });
    } catch (error) {
      const reason = error instanceof GitHubError ? error.message : error instanceof Error ? error.name : 'request failed';
      console.error(`Reports: ${reason}`);
      return answer(502, { ok: false, reason });
    }
  };
}
