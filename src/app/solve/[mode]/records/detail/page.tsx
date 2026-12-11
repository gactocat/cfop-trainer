import { notFound } from 'next/navigation';
import { SolveRecordPage } from '@/components/SolveRecordPage';
import type { Metadata } from 'next';
import { privatePage } from '@/lib/page-metadata';
import { modeOfSlug, SOLVE_MODE } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? privatePage(`${SOLVE_MODE[mode].label} Record`, `${SOLVE_MODE[mode].href}/records/detail`) : {};
}

// One solve of a kind's records: /solve/cfop/records/detail?id=<record id>.
export default async function SolveRecordDetailPage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveRecordPage mode={mode} />;
}
