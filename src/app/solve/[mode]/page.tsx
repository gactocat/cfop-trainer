import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InfoTipText } from '@/components/InfoTip';
import { PageHeading } from '@/components/PageIntro';
import { solveMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? solveMetadata(mode) : {};
}

// The solve itself is the layout's (it stays behind the pages under it);
// the page adds its heading, and its (i)'s text (what the page is for and how
// it is used) in its HTML, closed, as the (i) itself is drawn on the client.
export default async function SolvePage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return (
    <>
      <PageHeading heading={`solve.heading.${mode}`} />
      <InfoTipText help={`solve.screen.${mode}`} />
    </>
  );
}
