import { notFound } from 'next/navigation';
import { PllDetail } from '@/components/PllDetail';
import { PLL_IDS, type PllId } from '@/types/pll';

// One of the case's practice times, a page under them: ?id=<time id>.
export function generateStaticParams() {
  return PLL_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export default async function PllTimePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PLL_IDS.includes(id as PllId)) notFound();
  return <PllDetail pllId={id as PllId} view="time" />;
}
