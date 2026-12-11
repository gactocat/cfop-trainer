import { notFound } from 'next/navigation';
import { PllDetail } from '@/components/PllDetail';
import { PLL_IDS, type PllId } from '@/types/pll';
import type { Metadata } from 'next';
import { caseMetadata } from '@/lib/page-metadata';

export function generateStaticParams() {
  return PLL_IDS.map((id) => ({ id }));
}

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return caseMetadata('pll', (await params).id);
}

export default async function PllDetailPage({ params }: PageProps) {
  const { id } = await params;
  if (!PLL_IDS.includes(id as PllId)) {
    notFound();
  }
  return <PllDetail pllId={id as PllId} />;
}
