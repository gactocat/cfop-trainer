import { SITE_URL } from '@/lib/site-metadata';

// Every page may be crawled; a page with someone's own data says noindex
// itself (lib/page-metadata.ts). A route rather than app/robots.ts so it
// stays out of the iOS export (`.web.ts`, which metadata files do not take).
export const dynamic = 'force-static';

// A shared link's card image is open: X and other crawlers read robots.txt
// before fetching it. It comes before the /api/ rule, and `Allow: /` after,
// so a crawler that takes the first match reads the same as one that takes
// the longest.
export function GET() {
  const body = ['User-agent: *', 'Allow: /api/solve-card', 'Disallow: /api/', 'Allow: /', '', `Sitemap: ${SITE_URL}/sitemap.xml`, ''].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
