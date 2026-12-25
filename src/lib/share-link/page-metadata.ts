// A shared link's title, card and robots, from the data it holds: the same
// for /s?d=<data> and a short link's /s/<id>, but for the page's address.

import type { Metadata } from 'next';
import { decodePracticeLink } from '@/lib/practice-link';
import { caseNameOf } from '@/lib/practice-share';
import { solveCardPath } from '@/lib/share-image/card-address';
import { OPEN_GRAPH, SITE_NAME } from '@/lib/site-metadata';
import { decodeSolveLink } from '@/lib/solve/solve-link';
import { SOLVE_MODE } from '@/lib/solve/solve-modes';
import { formatShareTime } from '@/lib/solve/solve-stats';

export function sharedPageMetadata(data: string | null, path: string): Metadata {
  const record = decodeSolveLink(data);
  // Or a practice attempt's (practice-link.ts).
  const attempt = record ? null : decodePracticeLink(data);
  // Not to be listed by search engines: each is someone's solve.
  const robots = { index: false, follow: true };
  if ((!record && !attempt) || !data) return { title: SITE_NAME, robots };
  const title = record
    ? `${SOLVE_MODE[record.event].label} ${formatShareTime(record)} — ${SITE_NAME}`
    : `${caseNameOf(attempt!.practice, attempt!.caseId)} ${formatShareTime({ ms: attempt!.ms })} — ${SITE_NAME}`;
  const description = record
    ? record.turns ? 'Watch this solve turn by turn, at the speed it was made.' : 'See this solve and try the same scramble.'
    : attempt!.cube ? 'Watch this algorithm turn by turn, at the speed it was made.' : 'See this algorithm and practise the case.';
  // By the data for a short link too: the image is cached for good, and needs no database.
  const image = { url: solveCardPath(data), width: 1200, height: 630, alt: title };
  return {
    title,
    description,
    robots,
    alternates: { canonical: path },
    openGraph: { ...OPEN_GRAPH, title, description, url: path, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}
