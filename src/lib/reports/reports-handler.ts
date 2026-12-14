// The server's side of the admin console's reports (/api/reports, a
// web-only route; see docs/reports.md). The daily analytics reports and the
// features' effect pages live in a private GitHub repository, read and
// written here only, with a token the deployment holds (REPORTS_GITHUB_TOKEN,
// server-only). Neither the token nor a URL of the repository's contents
// ever reaches a client: a developer's browser gets the JSON and HTML
// through this route.
//
//   GET  /api/reports                  the daily reports, newest first
//   GET  /api/reports?date=D           one day: its proposals with their
//                                      replies, its HTML, the features it
//                                      names and the days before and after
//   GET  /api/reports?features=1       the features, open ones first
//   GET  /api/reports?feature=SLUG     one feature: its page and replies
//   POST /api/reports                  a reply {target_id, body} to a proposal
//                                      (YYYY-MM-DD-pN) or a feature
//                                      (feature-<slug>): written to
//                                      replies/<target id>/<time>.json, then
//                                      the webhook is told (never the body)
//
// Only a signed-in developer may ask (developer-check.ts). Without the token
// every answer is `{ ok: true, configured: false }`, which the screen shows
// as not set up yet.
//
// Framework-free, with fetch and the settings passed in, so
// scripts/verify-reports.mts can drive it with a fake GitHub.

import { checkDeveloper } from '@/lib/dev-mode/developer-check';
import { REPLY_MAX } from './reply-limit';

export interface ReportsHandlerOptions {
  supabaseUrl?: string;
  supabaseKey?: string;
  githubToken?: string;
  /** owner/name; gactocat/cfop-reports by default. */
  repository?: string;
  /** GitHub's REST API; another only in the checks and under `next dev`. */
  githubApi?: string;
  webhookUrl?: string;
  fetcher?: typeof fetch;
  now?: () => Date;
}

export interface ReportSummary {
  date: string;
  summary: string;
}

export interface ReportReply {
  body: string;
  created_at: string;
}

export interface ReportProposal {
  id: string;
  title: string;
  replies: ReportReply[];
}

export const FEATURE_STATUSES = ['measuring', 'effective', 'no_change', 'inconclusive'] as const;
export type FeatureStatus = (typeof FEATURE_STATUSES)[number];

export interface FeatureSummary {
  slug: string;
  title: string;
  /** YYYY-MM-DD, or '' when its file does not say. */
  released: string;
  status: FeatureStatus;
  closed: boolean;
  summary: string;
  updated_at: string | null;
}

export interface FeatureDetail extends FeatureSummary {
  html: string | null;
  replies: ReportReply[];
}

export interface ReportDay {
  date: string;
  generated_at: string | null;
  summary: string;
  proposals: ReportProposal[];
  /** The features the day's report looked at (those with a page). */
  features: Pick<FeatureSummary, 'slug' | 'title' | 'status'>[];
  html: string | null;
  /** The days before and after with a report, if any. */
  previous: string | null;
  next: string | null;
}

export type ReplyKind = 'proposal' | 'feature';

/** A reply as it is kept in the repository. */
export interface StoredReply {
  target_id: string;
  kind: ReplyKind;
  body: string;
  created_at: string;
}

/** What the webhook receives: no body, which is read back from GitHub. */
export interface ReportReplyWebhookBody {
  type: 'report_reply';
  target_id: string;
  kind: ReplyKind;
  created_at: string;
}

export { REPLY_MAX };
export const REPORTS_REPOSITORY = 'gactocat/cfop-reports';
const LIST_MAX = 120;
const REPLIES_MAX = 100;
const TIMEOUT_MS = 10000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PROPOSAL_ID = /^(\d{4}-\d{2}-\d{2})-[A-Za-z0-9_]{1,64}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const FEATURE_ID = /^feature-([a-z0-9][a-z0-9_-]{0,63})$/i;
const REPORT_JSON = /^reports\/(\d{4}-\d{2}-\d{2})\.json$/;
const FEATURE_JSON = /^features\/([^/]+)\.json$/;

class GitHubError extends Error {
  constructor(status: number) { super(`GitHub ${status}`); }
}

const text = (value: unknown, max = 2000) => (typeof value === 'string' ? value.slice(0, max) : '');

function readReportJson(raw: string, date: string) {
  const parsed = JSON.parse(raw) as { summary?: unknown; generated_at?: unknown; proposals?: unknown; features?: unknown } | null;
  const proposals = Array.isArray(parsed?.proposals) ? parsed.proposals : [];
  const features = Array.isArray(parsed?.features) ? parsed.features : [];
  return {
    summary: text(parsed?.summary, 500),
    generated_at: typeof parsed?.generated_at === 'string' ? parsed.generated_at : null,
    proposals: proposals.flatMap((item: { id?: unknown; title?: unknown } | null) => {
      const id = item?.id;
      if (typeof id !== 'string' || PROPOSAL_ID.exec(id)?.[1] !== date) return [];
      return [{ id, title: text(item?.title, 500) }];
    }),
    features: [...new Set(features.filter((slug): slug is string => typeof slug === 'string' && SLUG.test(slug)))],
  };
}

function readFeatureJson(raw: string, slug: string): FeatureSummary {
  const parsed = JSON.parse(raw) as Record<string, unknown> | null;
  const status = FEATURE_STATUSES.find((value) => value === parsed?.status) ?? 'measuring';
  return {
    slug,
    title: text(parsed?.title, 300) || slug,
    released: typeof parsed?.released === 'string' && DATE.test(parsed.released) ? parsed.released : '',
    status,
    closed: parsed?.closed === true,
    summary: text(parsed?.summary, 500),
    updated_at: typeof parsed?.updated_at === 'string' ? parsed.updated_at : null,
  };
}

/** Open features first, then closed; each newest released first. */
export const sortFeatures = <T extends Pick<FeatureSummary, 'closed' | 'released' | 'slug'>>(features: T[]) => [...features].sort(
  (a, b) => Number(a.closed) - Number(b.closed) || b.released.localeCompare(a.released) || a.slug.localeCompare(b.slug),
);

/** A reply's file name: its time, with `-` for `:` so that every system can check it out. */
export const replyFileName = (createdAt: string) => `${createdAt.replace(/:/g, '-')}.json`;

export function createReportsHandler(options: ReportsHandlerOptions) {
  const fetcher = options.fetcher ?? fetch;
  const api = (options.githubApi ?? 'https://api.github.com').replace(/\/+$/, '');
  const repository = options.repository ?? REPORTS_REPOSITORY;
  const now = options.now ?? (() => new Date());

  const github = (path: string, init: RequestInit & { raw?: boolean } = {}) => {
    const { raw, ...rest } = init;
    return fetcher(`${api}/repos/${repository}${path}`, {
      ...rest,
      headers: {
        Authorization: `Bearer ${options.githubToken}`,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'cfop-trainer-reports',
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  };
  const contentsPath = (path: string) => `/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  /** A file's text, or null when there is none. */
  const file = async (path: string): Promise<string | null> => {
    const response = await github(contentsPath(path), { raw: true });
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
  const featureSlugs = (all: string[]) => all.flatMap((path) => {
    const slug = FEATURE_JSON.exec(path)?.[1];
    return slug && SLUG.test(slug) ? [slug] : [];
  });
  const feature = async (slug: string): Promise<FeatureSummary | null> => {
    const raw = await file(`features/${slug}.json`);
    if (raw === null) return null;
    try { return readFeatureJson(raw, slug); } catch { return null; }
  };
  /** A target's replies, oldest first, from the files under replies/<target id>/. */
  const replies = async (all: string[], targetId: string): Promise<ReportReply[]> => {
    const prefix = `replies/${targetId}/`;
    const files = all.filter((path) => path.startsWith(prefix) && path.endsWith('.json') && !path.slice(prefix.length).includes('/'))
      .sort().slice(-REPLIES_MAX);
    const read = await Promise.all(files.map(async (path): Promise<ReportReply | null> => {
      try {
        const reply = JSON.parse((await file(path)) ?? 'null') as { body?: unknown; created_at?: unknown } | null;
        return typeof reply?.body === 'string' && typeof reply.created_at === 'string' ? { body: text(reply.body, REPLY_MAX), created_at: reply.created_at } : null;
      } catch {
        return null;
      }
    }));
    return read.filter((reply) => reply !== null).sort((a, b) => a.created_at.localeCompare(b.created_at));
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
    const [raw, html] = await Promise.all([file(`reports/${date}.json`), all.includes(`reports/${date}.html`) ? file(`reports/${date}.html`) : null]);
    if (raw === null) return null;
    const report = readReportJson(raw, date);
    const known = new Set(featureSlugs(all));
    const [proposals, features] = await Promise.all([
      Promise.all(report.proposals.map(async (proposal) => ({ ...proposal, replies: await replies(all, proposal.id) }))),
      Promise.all(report.features.filter((slug) => known.has(slug)).map(feature)),
    ]);
    return {
      date, generated_at: report.generated_at, summary: report.summary, proposals, html,
      features: features.flatMap((item) => (item ? [{ slug: item.slug, title: item.title, status: item.status }] : [])),
      // Newest first: the day before is after it in the list.
      previous: dates[index + 1] ?? null, next: dates[index - 1] ?? null,
    };
  };

  const features = async (): Promise<FeatureSummary[]> => {
    const read = await Promise.all(featureSlugs(await paths()).slice(0, LIST_MAX).map(feature));
    return sortFeatures(read.filter((item) => item !== null));
  };

  const featureDetail = async (slug: string): Promise<FeatureDetail | null> => {
    const all = await paths();
    if (!all.includes(`features/${slug}.json`)) return null;
    const [summary, html, kept] = await Promise.all([
      feature(slug), all.includes(`features/${slug}.html`) ? file(`features/${slug}.html`) : null, replies(all, `feature-${slug}`),
    ]);
    return summary && { ...summary, html, replies: kept };
  };

  /** Whether the reply's target is there: the proposal in its day's report, or the feature's file. */
  const targetExists = async (targetId: string, kind: ReplyKind) => {
    if (kind === 'feature') return (await feature(FEATURE_ID.exec(targetId)![1])) !== null;
    const date = PROPOSAL_ID.exec(targetId)![1];
    const raw = await file(`reports/${date}.json`);
    if (raw === null) return false;
    try { return readReportJson(raw, date).proposals.some((proposal) => proposal.id === targetId); } catch { return false; }
  };

  const reply = async (targetId: string, kind: ReplyKind, body: string) => {
    if (!(await targetExists(targetId, kind))) return null;
    const created_at = now().toISOString();
    const content: StoredReply = { target_id: targetId, kind, body, created_at };
    const written = await github(contentsPath(`replies/${targetId}/${replyFileName(created_at)}`), {
      method: 'PUT',
      body: JSON.stringify({
        message: `reply: ${targetId}`,
        content: Buffer.from(`${JSON.stringify(content, null, 2)}\n`, 'utf8').toString('base64'),
      }),
    });
    if (!written.ok) throw new GitHubError(written.status);
    // Told after the reply is kept; a failure here does not undo it.
    let notified = false;
    if (options.webhookUrl) {
      const hook: ReportReplyWebhookBody = { type: 'report_reply', target_id: targetId, kind, created_at };
      try {
        const sent = await fetcher(options.webhookUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(hook),
          cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        notified = sent.ok;
        if (!sent.ok) console.error(`Report reply ${targetId}: the webhook answered HTTP ${sent.status}`);
      } catch (error) {
        console.error(`Report reply ${targetId}: ${error instanceof Error ? error.name : 'webhook failed'}`);
      }
    }
    return { reply: { body, created_at } satisfies ReportReply, notified };
  };

  return async function handle(request: Request): Promise<Response> {
    const answer = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    if (request.method !== 'GET' && request.method !== 'POST') return answer(405, { ok: false, reason: 'method' });
    try {
      const check = await checkDeveloper(request, { supabaseUrl: options.supabaseUrl, supabaseKey: options.supabaseKey, fetcher });
      if (!check.ok) return answer(check.status, { ok: false, reason: check.reason });
    } catch (error) {
      return answer(502, { ok: false, reason: error instanceof Error ? error.name : 'auth failed' });
    }
    if (!options.githubToken) return answer(200, { ok: true, configured: false });

    try {
      if (request.method === 'GET') {
        const query = new URL(request.url).searchParams;
        const date = query.get('date');
        const slug = query.get('feature');
        if (date !== null) {
          if (!DATE.test(date)) return answer(400, { ok: false, reason: 'date' });
          const report = await day(date);
          return report ? answer(200, { ok: true, configured: true, report }) : answer(404, { ok: false, reason: 'report' });
        }
        if (slug !== null) {
          if (!SLUG.test(slug)) return answer(400, { ok: false, reason: 'feature' });
          const detail = await featureDetail(slug);
          return detail ? answer(200, { ok: true, configured: true, feature: detail }) : answer(404, { ok: false, reason: 'feature' });
        }
        if (query.has('features')) return answer(200, { ok: true, configured: true, features: await features() });
        return answer(200, { ok: true, configured: true, reports: await list() });
      }
      const raw = await request.text().catch(() => '');
      if (raw.length > REPLY_MAX * 8) return answer(413, { ok: false, reason: 'too large' });
      let input: { target_id?: unknown; body?: unknown } | null = null;
      try { input = JSON.parse(raw); } catch { /* checked below */ }
      const targetId = input?.target_id;
      const body = typeof input?.body === 'string' ? input.body.trim() : '';
      const kind: ReplyKind | null = typeof targetId !== 'string' ? null
        : FEATURE_ID.test(targetId) ? 'feature' : PROPOSAL_ID.test(targetId) ? 'proposal' : null;
      if (typeof targetId !== 'string' || !kind) return answer(400, { ok: false, reason: 'target' });
      if (!body || body.length > REPLY_MAX) return answer(400, { ok: false, reason: 'body' });
      const sent = await reply(targetId, kind, body);
      return sent ? answer(200, { ok: true, configured: true, ...sent }) : answer(404, { ok: false, reason: 'target' });
    } catch (error) {
      const reason = error instanceof GitHubError ? error.message : error instanceof Error ? error.name : 'request failed';
      console.error(`Reports: ${reason}`);
      return answer(502, { ok: false, reason });
    }
  };
}
