import { notFound } from 'next/navigation';
import { OLLDetail } from '@/components/OLLDetail';
import { OLL_IDS, type OLLId } from '@/types/oll';

// One of the case's practice times, a page under them: ?id=<time id>.
export function generateStaticParams() {
  return OLL_IDS.map((id) => ({ id }));
}

export const dynamicParams = false;

export default async function OLLTimePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!OLL_IDS.includes(id as OLLId)) notFound();
  return <OLLDetail ollId={id as OLLId} view="time" />;
}
