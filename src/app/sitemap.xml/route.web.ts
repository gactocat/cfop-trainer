import { localePath } from '@/lib/locale-path';
import { indexedPaths } from '@/lib/site-pages';
import { SITE_URL } from '@/lib/site-metadata';

// The pages to be found by search (lib/site-pages.ts), each in English and
// under /ja in Japanese (lib/locale-path.ts), each naming the other as its
// alternate, English the default. A route rather than app/sitemap.ts so it
// stays out of the iOS export, like robots.txt.
export const dynamic = 'force-static';

const url = (path: string) => `${SITE_URL}${path === '/' ? '' : path}`;

export function GET() {
  const urls = indexedPaths().flatMap((path) => {
    const ja = localePath(path, 'ja');
    const alternates = [
      `    <xhtml:link rel="alternate" hreflang="en" href="${url(path)}"/>`,
      `    <xhtml:link rel="alternate" hreflang="ja" href="${url(ja)}"/>`,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${url(path)}"/>`,
    ];
    return [path, ja].map((loc) => [`  <url>`, `    <loc>${url(loc)}</loc>`, ...alternates, `  </url>`].join('\n'));
  });
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
