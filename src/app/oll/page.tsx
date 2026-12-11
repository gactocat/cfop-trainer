import { OLLHome } from '@/components/OLLHome';
import { listMetadata } from '@/lib/page-metadata';

export const metadata = listMetadata('oll');

export default function OLLHomePage() {
  return <OLLHome />;
}
