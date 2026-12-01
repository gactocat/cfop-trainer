import type { Metadata } from 'next';
import { LandingPage } from '@/components/LandingPage';
import { OPEN_GRAPH } from '@/lib/site-metadata';

// Only the top page names its URL: in the layout every page would point at /.
export const metadata: Metadata = {
  openGraph: { ...OPEN_GRAPH, url: '/' },
};

export default function HomePage() {
  return <LandingPage />;
}
