import { notFound } from 'next/navigation';
import { OLLDetail } from '@/components/OLLDetail';
import { OLL_IDS, type OLLId } from '@/types/oll';
import type { Metadata } from 'next';
import { caseName, privatePage } from '@/lib/page-metadata';

// The case's practice times, all its algorithms' together: a page under the case's.
export function generateStaticParams() {
  return OLL_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return privatePage(`${caseName('oll', id)} Times`, `/oll/${encodeURIComponent(id)}/times`);
}

export default async function OLLTimesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!OLL_IDS.includes(id as OLLId)) notFound();
  return <OLLDetail ollId={id as OLLId} view="times" />;
}
