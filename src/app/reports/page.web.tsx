import { Suspense } from 'react';
import { ReportsHome } from '@/components/Reports';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Reports', '/reports');

// The daily analytics reports and the features' effect pages (?tab=features),
// for developers only (others are sent to the top page). `.web.tsx`: the iOS
// app has no server to read them through.
export default function ReportsPage() {
  return <Suspense fallback={null}><ReportsHome /></Suspense>;
}
