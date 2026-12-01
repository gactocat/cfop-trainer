// Draws a solve's share image from what the app sends; see
// lib/share-image/render.tsx. The `.web.ts` extension keeps it out of the
// iOS static export (see next.config.ts): the app calls the website's.

import { handleShareImage } from '@/lib/share-image/render';

export const dynamic = 'force-dynamic';

export function POST(request: Request) { return handleShareImage(request); }
export function OPTIONS(request: Request) { return handleShareImage(request); }
