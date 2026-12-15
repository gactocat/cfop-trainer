import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageIntro } from '@/components/PageIntro';
import { solveMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? solveMetadata(mode) : {};
}

// The solve itself is the layout's (it stays behind the pages under it);
// the page adds its heading and a line on what it is for, under the solve.
export default async function SolvePage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return <PageIntro heading={`solve.heading.${mode}`} text={`solve.intro.${mode}`} />;
}
