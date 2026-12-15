import { Suspense } from 'react';
import { ReleaseView } from '@/components/Reports';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Release', '/reports/release');

// One release's page, ?slug=<slug>: what changed, with screenshots, and a
// larger release's effect; for developers only. `.web.tsx`: the iOS app has
// no server to read it through.
export default function ReportReleasePage() {
  return <Suspense fallback={null}><ReleaseView /></Suspense>;
}
