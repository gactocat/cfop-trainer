import { StatsPage } from '@/components/StatsPage';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Stats', '/stats');

// Full Solve's stats: /stats (?from=records only steers the header's back).
export default function Stats() {
  return <StatsPage />;
}
