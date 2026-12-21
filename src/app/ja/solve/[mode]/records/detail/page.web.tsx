import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SolveRecordPage } from '@/components/SolveRecordPage';
import { jaRecordsPage } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? jaRecordsPage(mode, true) : {};
}

// One solve of a kind's records read in Japanese (app/solve/[mode]/records/detail).
export default async function JaSolveRecordDetailPage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveRecordPage mode={mode} />;
}
