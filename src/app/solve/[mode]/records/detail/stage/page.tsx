import { notFound } from 'next/navigation';
import { SolveStagePage } from '@/components/SolveStagePage';
import { modeOfSlug } from '@/lib/solve/solve-modes';

// One stage of a solve in the records: /solve/cfop/records/detail/stage?id=<record id>&stage=<stage>.
export default async function SolveRecordStagePage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveStagePage mode={mode} />;
}
