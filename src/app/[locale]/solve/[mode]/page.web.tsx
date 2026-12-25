import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InfoTipText } from '@/components/InfoTip';
import { PageHeading } from '@/components/PageIntro';
import type { PathLocale } from '@/i18n/path-locales';
import { solveMetadata } from '@/lib/page-metadata';
import { modeOfSlug } from '@/lib/solve/solve-modes';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathLocale; mode: string }> }): Promise<Metadata> {
  const { locale, mode: slug } = await params;
  const mode = modeOfSlug(slug);
  return mode ? solveMetadata(mode, locale) : {};
}

export default async function LocaleSolvePage({ params }: { params: Promise<{ mode: string }> }) {
  const mode = modeOfSlug((await params).mode);
  if (!mode) notFound();
  return (
    <>
      <PageHeading heading={`solve.heading.${mode}`} />
      <InfoTipText help={`solve.screen.${mode}`} />
    </>
  );
}
