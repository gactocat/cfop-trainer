import type { Metadata } from 'next';
import { F2LHome } from '@/components/F2LHome';
import type { PathLocale } from '@/i18n/path-locales';
import { listMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathLocale }> }): Promise<Metadata> {
  return listMetadata('f2l', (await params).locale);
}

export default function LocaleF2LListPage() {
  return <F2LHome />;
}
