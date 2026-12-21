import { OLLHome } from '@/components/OLLHome';
import { listMetadata } from '@/lib/page-metadata';

export const metadata = listMetadata('oll', 'ja');

export default function JaOLLListPage() {
  return <OLLHome />;
}
