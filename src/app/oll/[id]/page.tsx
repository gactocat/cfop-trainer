import { notFound } from 'next/navigation';
import { OLLDetail } from '@/components/OLLDetail';
import { OLL_IDS, type OLLId } from '@/types/oll';
import type { Metadata } from 'next';
import { caseMetadata } from '@/lib/page-metadata';

export function generateStaticParams() {
  return OLL_IDS.map((id) => ({ id }));
}

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return caseMetadata('oll', (await params).id);
}

export default async function OLLDetailPage({ params }: PageProps) {
  const { id } = await params;
  if (!OLL_IDS.includes(id as OLLId)) {
    notFound();
  }
  return <OLLDetail ollId={id as OLLId} />;
}
