import { notFound } from 'next/navigation';
import { PllDetail } from '@/components/PllDetail';
import { PLL_IDS, type PllId } from '@/types/pll';

// The case's practice times, all its algorithms' together: a page under the case's.
export function generateStaticParams() {
  return PLL_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export default async function PllTimesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PLL_IDS.includes(id as PllId)) notFound();
  return <PllDetail pllId={id as PllId} view="times" />;
}
