// The admin console's reports, read from and replied to in their private
// GitHub repository; see lib/reports/reports-handler.ts and docs/reports.md.
// The `.web.ts` extension keeps it out of the iOS static export (see
// next.config.ts); the app does not show the reports.

import { createReportsHandler } from '@/lib/reports/reports-handler';

export const dynamic = 'force-dynamic';

const handler = () => createReportsHandler({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  githubToken: process.env.REPORTS_GITHUB_TOKEN,
  webhookUrl: process.env.REPORT_REPLY_WEBHOOK_URL,
  // A stand-in GitHub for trying the screens locally; never in production.
  githubApi: process.env.NODE_ENV === 'production' ? undefined : process.env.REPORTS_GITHUB_API,
});

export function GET(request: Request) { return handler()(request); }
export function POST(request: Request) { return handler()(request); }
