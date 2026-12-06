import { Suspense } from 'react';
import { StatsPage } from '@/components/StatsPage';

// One kind of solve's stats: /stats?mode=cfop (the kind in the query, so the page is prerendered once).
export default function Stats() {
  return <Suspense fallback={null}><StatsPage /></Suspense>;
}
