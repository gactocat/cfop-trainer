import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SolveRecords } from '@/components/SolveRecords';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { recordsMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment; mode: string }> }): Promise<Metadata> {
  const { locale, mode: slug } = await params;
  const mode = modeOfSlug(slug);
  return mode ? recordsMetadata(mode, false, segmentLocale(locale)) : {};
}

// A kind of solve's records in another language (app/solve/[mode]/records),
// under that language's solve layout so the solve stays behind them.
export default async function LocaleSolveRecordsPage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveRecords mode={mode} className="mx-auto w-full max-w-2xl" />;
}
