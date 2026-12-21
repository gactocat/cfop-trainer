import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { F2LDetail } from '@/components/F2LDetail';
import { caseMetadata } from '@/lib/page-metadata';
import { F2L_IDS, type F2LId } from '@/types/f2l';

export function generateStaticParams() {
  return F2L_IDS.map((id) => ({ id }));
}

// Only the cases: nothing under /ja is drawn on request.
export const dynamicParams = false;

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return caseMetadata('f2l', (await params).id, 'ja');
}

export default async function JaF2LCasePage({ params }: PageProps) {
  const { id } = await params;
  if (!F2L_IDS.includes(id as F2LId)) notFound();
  return <F2LDetail f2lId={id as F2LId} />;
}
