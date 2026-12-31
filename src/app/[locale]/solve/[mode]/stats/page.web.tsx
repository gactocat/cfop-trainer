import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StatsPage } from '@/components/StatsPage';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { statsMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment }> }): Promise<Metadata> {
  return statsMetadata(segmentLocale((await params).locale));
}

// Stats under Full Solve in another language (app/solve/[mode]/stats), under
// that language's solve layout so the solve stays behind it.
export default async function LocaleSolveStatsPage({ params }: { params: Promise<{ mode: string }> }) {
  if (modeOfSlug((await params).mode) !== 'cfop') notFound();
  return <StatsPage />;
}
