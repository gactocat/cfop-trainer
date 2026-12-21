import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PllDetail } from '@/components/PllDetail';
import { caseMetadata } from '@/lib/page-metadata';
import { PLL_IDS, type PllId } from '@/types/pll';

export function generateStaticParams() {
  return PLL_IDS.map((id) => ({ id }));
}

// Only the cases: nothing under /ja is drawn on request.
export const dynamicParams = false;

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return caseMetadata('pll', (await params).id, 'ja');
}

export default async function JaPllCasePage({ params }: PageProps) {
  const { id } = await params;
  if (!PLL_IDS.includes(id as PllId)) notFound();
  return <PllDetail pllId={id as PllId} />;
}
