// Saves an inquiry from the contact form; see lib/inquiry/inquiry-handler.ts.
// The `.web.ts` extension keeps it out of the iOS static export (see
// next.config.ts): the app calls the website's.

import { createInquiryHandler } from '@/lib/inquiry/inquiry-handler';

export const dynamic = 'force-dynamic';

const handler = () => createInquiryHandler({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  webhookUrl: process.env.INQUIRY_WEBHOOK_URL,
  webhookSecret: process.env.INQUIRY_WEBHOOK_SECRET,
});

export function POST(request: Request) { return handler()(request); }
export function OPTIONS(request: Request) { return handler()(request); }
