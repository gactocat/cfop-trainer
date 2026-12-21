import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InfoTipText } from '@/components/InfoTip';
import { PageHeading } from '@/components/PageIntro';
import { solveMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ mode: string }> }): Promise<Metadata> {
  const mode = modeOfSlug((await params).mode);
  return mode ? solveMetadata(mode, 'ja') : {};
}

export default async function JaSolvePage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return (
    <>
      <PageHeading heading={`solve.heading.${mode}`} />
      <InfoTipText help={`solve.screen.${mode}`} />
    </>
  );
}
