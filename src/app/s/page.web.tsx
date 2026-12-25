import type { Metadata } from 'next';
import { SharedSolvePage } from '@/components/SharedSolvePage';
import { OPEN_GRAPH, SITE_NAME } from '@/lib/site-metadata';
import { decodePracticeLink } from '@/lib/practice-link';
import { caseNameOf } from '@/lib/practice-share';
import { solveCardPath } from '@/lib/share-image/card-address';
import { decodeSolveLink, SOLVE_LINK_PARAM, SOLVE_LINK_PATH } from '@/lib/solve/solve-link';
import { SOLVE_MODE } from '@/lib/solve/solve-modes';
import { formatShareTime } from '@/lib/solve/solve-stats';

// A solve shared as a link: /s?d=<the solve> (lib/solve/solve-link.ts). The
// one page drawn on request rather than prerendered, so a link's card
// (Open Graph, X) shows that solve: its time in the title and its image
// (/api/solve-card) from the same data. The `.web.tsx` extension keeps it
// out of the iOS export, which has no server; the app's links open the
// website.

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const dataOf = async (searchParams: Props['searchParams']) => {
  const value = (await searchParams)[SOLVE_LINK_PARAM];
  return typeof value === 'string' ? value : null;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const data = await dataOf(searchParams);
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
  const image = { url: solveCardPath(data), width: 1200, height: 630, alt: title };
  return {
    title,
    description,
    robots,
    alternates: { canonical: `${SOLVE_LINK_PATH}?${SOLVE_LINK_PARAM}=${data}` },
    openGraph: { ...OPEN_GRAPH, title, description, url: `${SOLVE_LINK_PATH}?${SOLVE_LINK_PARAM}=${data}`, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

export default async function SharedSolve({ searchParams }: Props) {
  return <SharedSolvePage data={await dataOf(searchParams)} />;
}
