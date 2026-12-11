import { SITE_URL } from '@/lib/site-metadata';

// Every page may be crawled; a page with someone's own data says noindex
// itself (lib/page-metadata.ts). A route rather than app/robots.ts so it
// stays out of the iOS export (`.web.ts`, which metadata files do not take).
export const dynamic = 'force-static';

export function GET() {
  const body = ['User-agent: *', 'Allow: /', 'Disallow: /api/', '', `Sitemap: ${SITE_URL}/sitemap.xml`, ''].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
