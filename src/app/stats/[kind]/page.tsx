import type { Metadata } from 'next';
import { StatsCasesPage } from '@/components/StatsCases';
import { privatePage } from '@/lib/page-metadata';
import type { CaseKind } from '@/lib/solve/solve-analysis';

interface PageProps { params: Promise<{ kind: string }> }

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { kind } = await params;
  return privatePage(`${kind.toUpperCase()} Stats`, `/stats/${kind}`);
}

// Every case of a kind met in Full Solves: /stats/oll (?range=100 or 12).
export default async function StatsCases({ params }: PageProps) {
  return <StatsCasesPage kind={(await params).kind as CaseKind} />;
}
