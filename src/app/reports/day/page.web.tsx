import { Suspense } from 'react';
import { ReportDayView } from '@/components/Reports';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Report', '/reports/day');

// One day's report, ?date=YYYY-MM-DD, with replies to its proposals; for
// developers only. `.web.tsx`: the iOS app has no server to read it through.
export default function ReportDayPage() {
  return <Suspense fallback={null}><ReportDayView /></Suspense>;
}
