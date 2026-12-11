import { notFound } from 'next/navigation';
import { SolveRecords } from '@/components/SolveRecords';
import type { Metadata } from 'next';
import { privatePage } from '@/lib/page-metadata';
import { modeOfSlug, SOLVE_MODE } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? privatePage(`${SOLVE_MODE[mode].label} Records`, `${SOLVE_MODE[mode].href}/records`) : {};
}

// A kind of solve's records: /solve/cfop/records.
export default async function SolveRecordsPage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveRecords mode={mode} className="mx-auto w-full max-w-2xl" />;
}
