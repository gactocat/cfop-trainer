import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SolveShell } from '@/components/ScreenShells';
import { modeOfSlug, SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';

// A kind of solve's Japanese page (app/solve/[mode]/layout.tsx), and its
// records and one solve of them, noindex and unlisted, so the solve stays
// behind them (KeptScreen) for whoever reads it in Japanese.
export function generateStaticParams() {
  return SOLVE_MODES.map((mode) => ({ mode: SOLVE_MODE[mode].slug }));
}

export const dynamicParams = false;

export default async function JaSolveLayout({ params, children }: { params: Promise<{ mode: string }>; children: ReactNode }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <SolveShell mode={mode}>{children}</SolveShell>;
}
