import type { Metadata } from 'next';
import { OLLHome } from '@/components/OLLHome';
import type { PathLocale } from '@/i18n/path-locales';
import { listMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathLocale }> }): Promise<Metadata> {
  return listMetadata('oll', (await params).locale);
}

export default function LocaleOLLListPage() {
  return <OLLHome />;
}
