import { getSupabase } from '@/lib/supabase';
import type { FeatureDetail, FeatureSummary, ReportDay, ReportReply, ReportSummary } from './reports-handler';

// The admin console's reports as the browser asks for them: through the
// website's /api/reports with the account's access token (the server checks
// it is a developer's). `null` is the server's answer that the reports are
// not set up yet (no GitHub token in the deployment).

export type { FeatureDetail, FeatureStatus, FeatureSummary, ReportDay, ReportProposal, ReportReply, ReportSummary } from './reports-handler';
export { REPLY_MAX } from './reply-limit';

export class ReportsError extends Error {
  readonly status: number;
  constructor(status: number) { super(`Reports ${status}`); this.status = status; }
}

async function ask<T>(init: RequestInit & { query?: string } = {}): Promise<T | null> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new ReportsError(401);
  const { query = '', ...rest } = init;
  const response = await fetch(`/api/reports${query}`, {
    ...rest,
    headers: { Authorization: `Bearer ${token}`, ...(rest.body ? { 'Content-Type': 'application/json' } : {}) },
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
  return (await ask<{ report: ReportDay }>({ query: `?date=${encodeURIComponent(date)}` }))?.report ?? null;
}

export async function listFeatures(): Promise<FeatureSummary[] | null> {
  return (await ask<{ features: FeatureSummary[] }>({ query: '?features=1' }))?.features ?? null;
}

export async function loadFeature(slug: string): Promise<FeatureDetail | null> {
  return (await ask<{ feature: FeatureDetail }>({ query: `?feature=${encodeURIComponent(slug)}` }))?.feature ?? null;
}

/** A reply to a proposal (its id) or a feature (`feature-<slug>`). */
export async function sendReply(targetId: string, body: string): Promise<ReportReply | null> {
  const sent = await ask<{ reply: ReportReply }>({ method: 'POST', body: JSON.stringify({ target_id: targetId, body }) });
  return sent?.reply ?? null;
}
