import { Suspense } from 'react';
import { FeatureView } from '@/components/Reports';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Feature', '/reports/feature');

// One feature's effect page, ?slug=<slug>, with replies to it; for developers
// only. `.web.tsx`: the iOS app has no server to read it through.
export default function ReportFeaturePage() {
  return <Suspense fallback={null}><FeatureView /></Suspense>;
}
