import { notFound } from 'next/navigation';
import { PllDetail } from '@/components/PllDetail';
import { PLL_IDS, type PllId } from '@/types/pll';
import type { Metadata } from 'next';
import { caseName, privatePage } from '@/lib/page-metadata';

// The case's practice times, all its algorithms' together: a page under the case's.
export function generateStaticParams() {
  return PLL_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return privatePage(`${caseName('pll', id)} Times`, `/pll/${encodeURIComponent(id)}/times`);
}

export default async function PllTimesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PLL_IDS.includes(id as PllId)) notFound();
  return <PllDetail pllId={id as PllId} view="times" />;
}
