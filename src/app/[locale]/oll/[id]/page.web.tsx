import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OLLDetail } from '@/components/OLLDetail';
import type { PathLocale } from '@/i18n/path-locales';
import { caseMetadata } from '@/lib/page-metadata';
import { OLL_IDS, type OLLId } from '@/types/oll';

export function generateStaticParams() {
  return OLL_IDS.map((id) => ({ id }));
}

// Only the cases: nothing in these languages is drawn on request.
export const dynamicParams = false;

interface PageProps {
  params: Promise<{ locale: PathLocale; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, id } = await params;
  return caseMetadata('oll', id, locale);
}

export default async function LocaleOLLCasePage({ params }: PageProps) {
  const { id } = await params;
  if (!OLL_IDS.includes(id as OLLId)) notFound();
  return <OLLDetail ollId={id as OLLId} />;
}
