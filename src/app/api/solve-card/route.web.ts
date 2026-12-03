// A share link's card image (Open Graph, X): GET /api/solve-card?d=<the
// solve>, drawn from the link's data; see lib/share-image/render.tsx. Web
// only (route.web.ts), like the share image.

import { handleSolveCard } from '@/lib/share-image/render';

export const dynamic = 'force-dynamic';

export function GET(request: Request) { return handleSolveCard(request); }
