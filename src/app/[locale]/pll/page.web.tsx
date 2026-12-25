import type { Metadata } from 'next';
import { Home } from '@/components/Home';
import type { PathLocale } from '@/i18n/path-locales';
import { listMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathLocale }> }): Promise<Metadata> {
  return listMetadata('pll', (await params).locale);
}

export default function LocalePllListPage() {
  return <Home />;
}
