import { notFound } from 'next/navigation';
import { F2LDetail } from '@/components/F2LDetail';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import type { Metadata } from 'next';
import { caseName, privatePage } from '@/lib/page-metadata';

// The case's practice times, all its algorithms' together: a page under the case's.
export function generateStaticParams() {
  return F2L_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return privatePage(`${caseName('f2l', id)} Times`, `/f2l/${encodeURIComponent(id)}/times`);
}

export default async function F2LTimesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!F2L_IDS.includes(id as F2LId)) notFound();
  return <F2LDetail f2lId={id as F2LId} view="times" />;
}
