import { notFound } from 'next/navigation';
import { F2LDetail } from '@/components/F2LDetail';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import type { Metadata } from 'next';
import { caseName, privatePage } from '@/lib/page-metadata';

// One of the case's practice times, a page under them: ?id=<time id>.
export function generateStaticParams() {
  return F2L_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return privatePage(`${caseName('f2l', id)} Time`, `/f2l/${encodeURIComponent(id)}/times/detail`);
}

export default async function F2LTimePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!F2L_IDS.includes(id as F2LId)) notFound();
  return <F2LDetail f2lId={id as F2LId} view="time" />;
}
