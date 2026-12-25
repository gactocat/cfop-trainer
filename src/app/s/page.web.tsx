import type { Metadata } from 'next';
import { SharedSolvePage } from '@/components/SharedSolvePage';
import { sharedPageMetadata } from '@/lib/share-link/page-metadata';
import { SOLVE_LINK_PARAM, SOLVE_LINK_PATH } from '@/lib/solve/solve-link';

// A solve shared as a link: /s?d=<the solve> (lib/solve/solve-link.ts), or
// the short /s/<id> beside it. Drawn on request rather than prerendered, so
// a link's card (Open Graph, X) shows that solve: its time in the title and
// its image (/api/solve-card) from the same data. The `.web.tsx` extension
// keeps it out of the iOS export, which has no server; the app's links open
// the website.

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const dataOf = async (searchParams: Props['searchParams']) => {
  const value = (await searchParams)[SOLVE_LINK_PARAM];
  return typeof value === 'string' ? value : null;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const data = await dataOf(searchParams);
  return sharedPageMetadata(data, `${SOLVE_LINK_PATH}?${SOLVE_LINK_PARAM}=${data}`);
}

export default async function SharedSolve({ searchParams }: Props) {
  return <SharedSolvePage data={await dataOf(searchParams)} />;
}
