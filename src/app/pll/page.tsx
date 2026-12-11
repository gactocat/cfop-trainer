import { Home } from '@/components/Home';
import { listMetadata } from '@/lib/page-metadata';

export const metadata = listMetadata('pll');

export default function PllHomePage() {
  return <Home />;
}
