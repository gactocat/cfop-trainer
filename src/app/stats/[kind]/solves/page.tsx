import type { Metadata } from 'next';
import { StatsCaseSolvesPage } from '@/components/StatsCases';
import { privatePage } from '@/lib/page-metadata';
import type { CaseKind } from '@/lib/solve/solve-analysis';

interface PageProps { params: Promise<{ kind: string }> }

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { kind } = await params;
  return privatePage(`${kind.toUpperCase()} Case Solves`, `/stats/${kind}/solves`);
}

// The solves a case came up in: /stats/oll/solves?case=OLL-27 (&range=100 or 12).
export default async function StatsCaseSolves({ params }: PageProps) {
  return <StatsCaseSolvesPage kind={(await params).kind as CaseKind} />;
}
