import { getSupabase } from '@/lib/supabase';
import type { ReleaseDetail, ReleaseSummary, ReportDay, ReportSummary } from './reports-handler';

// The admin console's reports as the browser asks for them: through the
// website's /api/reports with the account's access token (the server checks
// it is a developer's). `null` is the server's answer that the reports are
// not set up yet (no GitHub token in the deployment).

export type { ReleaseDetail, ReleaseSummary, ReportDay, ReportProposal, ReportSummary } from './reports-handler';
export type * from './report-content';

export class ReportsError extends Error {
  readonly status: number;
  constructor(status: number) { super(`Reports ${status}`); this.status = status; }
}

async function ask<T>(query = ''): Promise<T | null> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new ReportsError(401);
  const response = await fetch(`/api/reports${query}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new ReportsError(response.status);
  const body = (await response.json()) as { configured?: boolean } & T;
  return body.configured === false ? null : body;
}

export async function listReports(): Promise<ReportSummary[] | null> {
  return (await ask<{ reports: ReportSummary[] }>())?.reports ?? null;
}

export async function loadReport(date: string): Promise<ReportDay | null> {
  return (await ask<{ report: ReportDay }>(`?date=${encodeURIComponent(date)}`))?.report ?? null;
}

export async function listReleases(): Promise<ReleaseSummary[] | null> {
  return (await ask<{ releases: ReleaseSummary[] }>('?releases=1'))?.releases ?? null;
}

export async function loadRelease(slug: string): Promise<ReleaseDetail | null> {
  return (await ask<{ release: ReleaseDetail }>(`?release=${encodeURIComponent(slug)}`))?.release ?? null;
}

/** A release's image (releases/<slug>/<name>), read with the account's token; a blob, as an <img> cannot send it. */
export async function loadReleaseImage(path: string): Promise<Blob> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new ReportsError(401);
  const response = await fetch(`/api/reports?image=${encodeURIComponent(path)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) throw new ReportsError(response.ok ? 503 : response.status);
  return response.blob();
}
