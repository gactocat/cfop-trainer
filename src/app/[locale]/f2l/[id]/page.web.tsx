import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { F2LDetail } from '@/components/F2LDetail';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { caseMetadata } from '@/lib/page-metadata';
import { F2L_IDS, type F2LId } from '@/types/f2l';

export function generateStaticParams() {
  return F2L_IDS.map((id) => ({ id }));
}

// Only the cases: nothing in these languages is drawn on request.
export const dynamicParams = false;

interface PageProps {
  params: Promise<{ locale: PathSegment; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, id } = await params;
  return caseMetadata('f2l', id, segmentLocale(locale));
}

export default async function LocaleF2LCasePage({ params }: PageProps) {
  const { id } = await params;
  if (!F2L_IDS.includes(id as F2LId)) notFound();
  return <F2LDetail f2lId={id as F2LId} />;
}
