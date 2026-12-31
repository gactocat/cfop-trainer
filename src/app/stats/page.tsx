import { StatsPage } from '@/components/StatsPage';
import { statsMetadata } from '@/lib/page-metadata';

export const metadata = statsMetadata();

// Full Solve's stats: /stats. Full Solve's own button opens it at /solve/cfop/stats.
export default function Stats() {
  return <StatsPage />;
}
