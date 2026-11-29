import { notFound } from 'next/navigation';
import { SolveStagePage } from '@/components/SolveStagePage';
import { modeOfSlug } from '@/lib/solve/solve-modes';

// One stage of the solve on the result: /solve/cfop/stage?id=<record id>&stage=<stage>.
export default async function SolveResultStagePage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveStagePage mode={mode} />;
}
