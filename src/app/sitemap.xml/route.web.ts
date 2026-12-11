import { indexedPaths } from '@/lib/site-pages';
import { SITE_URL } from '@/lib/site-metadata';

// The pages to be found by search (lib/site-pages.ts). A route rather than
// app/sitemap.ts so it stays out of the iOS export, like robots.txt.
export const dynamic = 'force-static';

export function GET() {
  const urls = indexedPaths().map((path) => `  <url><loc>${SITE_URL}${path === '/' ? '' : path}</loc></url>`);
  const body = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
