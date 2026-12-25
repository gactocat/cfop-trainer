// Keeps a long share link and answers its short one's id; see
// lib/share-link/share-link-handler.ts. The `.web.ts` extension keeps it out
// of the iOS static export (see next.config.ts): the app calls the website's.

import { createShareLinkHandler } from '@/lib/share-link/share-link-handler';

export const dynamic = 'force-dynamic';

const handler = () => createShareLinkHandler({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

export function POST(request: Request) { return handler()(request); }
export function OPTIONS(request: Request) { return handler()(request); }
