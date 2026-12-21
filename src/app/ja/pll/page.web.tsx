import { Home } from '@/components/Home';
import { listMetadata } from '@/lib/page-metadata';

export const metadata = listMetadata('pll', 'ja');

export default function JaPllListPage() {
  return <Home />;
}
