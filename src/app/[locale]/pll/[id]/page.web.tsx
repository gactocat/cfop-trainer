import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PllDetail } from '@/components/PllDetail';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { caseMetadata } from '@/lib/page-metadata';
import { PLL_IDS, type PllId } from '@/types/pll';

export function generateStaticParams() {
  return PLL_IDS.map((id) => ({ id }));
}

// Only the cases: nothing in these languages is drawn on request.
export const dynamicParams = false;

interface PageProps {
  params: Promise<{ locale: PathSegment; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, id } = await params;
  return caseMetadata('pll', id, segmentLocale(locale));
}

export default async function LocalePllCasePage({ params }: PageProps) {
  const { id } = await params;
  if (!PLL_IDS.includes(id as PllId)) notFound();
  return <PllDetail pllId={id as PllId} />;
}
