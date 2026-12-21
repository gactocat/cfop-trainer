import { F2LHome } from '@/components/F2LHome';
import { listMetadata } from '@/lib/page-metadata';

export const metadata = listMetadata('f2l', 'ja');

export default function JaF2LListPage() {
  return <F2LHome />;
}
