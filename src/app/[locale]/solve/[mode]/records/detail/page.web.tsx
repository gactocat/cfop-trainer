import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SolveRecordPage } from '@/components/SolveRecordPage';
import type { PathLocale } from '@/i18n/path-locales';
import { recordsMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathLocale; mode: string }> }): Promise<Metadata> {
  const { locale, mode: slug } = await params;
  const mode = modeOfSlug(slug);
  return mode ? recordsMetadata(mode, true, locale) : {};
}

// One solve of a kind's records in another language (app/solve/[mode]/records/detail).
export default async function LocaleSolveRecordDetailPage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveRecordPage mode={mode} />;
}
