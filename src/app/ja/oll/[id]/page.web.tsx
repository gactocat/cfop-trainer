import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OLLDetail } from '@/components/OLLDetail';
import { caseMetadata } from '@/lib/page-metadata';
import { OLL_IDS, type OLLId } from '@/types/oll';

export function generateStaticParams() {
  return OLL_IDS.map((id) => ({ id }));
}

// Only the cases: nothing under /ja is drawn on request.
export const dynamicParams = false;

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return caseMetadata('oll', (await params).id, 'ja');
}

export default async function JaOLLCasePage({ params }: PageProps) {
  const { id } = await params;
  if (!OLL_IDS.includes(id as OLLId)) notFound();
  return <OLLDetail ollId={id as OLLId} />;
}
