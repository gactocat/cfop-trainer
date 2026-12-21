import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SolveRecords } from '@/components/SolveRecords';
import { jaRecordsPage } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? jaRecordsPage(mode, false) : {};
}

// A kind of solve's records read in Japanese (app/solve/[mode]/records),
// under the Japanese solve's layout so the solve stays behind them.
export default async function JaSolveRecordsPage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveRecords mode={mode} className="mx-auto w-full max-w-2xl" />;
}
