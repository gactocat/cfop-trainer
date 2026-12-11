import type { Metadata } from 'next';
import { solveMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? solveMetadata(mode) : {};
}

// The solve itself is the layout's (it stays behind the pages under it).
export default function SolvePage() {
  return null;
}
