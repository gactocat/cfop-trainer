import { notFound } from 'next/navigation';
import { StatsPage } from '@/components/StatsPage';
import { statsMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export const metadata = statsMetadata();

// Stats as Full Solve's header opens it: /solve/cfop/stats, the page at
// /stats once more, under the solve so that its result stays behind it
// (KeptScreen). The other kinds have none.
export default async function SolveStatsPage({ params }: { params: Promise<{ mode: string }> }) {
  if (modeOfSlug((await params).mode) !== 'cfop') notFound();
  return <StatsPage />;
}
