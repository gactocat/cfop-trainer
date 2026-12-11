import { F2LHome } from '@/components/F2LHome';
import { listMetadata } from '@/lib/page-metadata';

export const metadata = listMetadata('f2l');

export default function F2LHomePage() {
  return <F2LHome />;
}
