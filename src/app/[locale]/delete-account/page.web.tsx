import type { Metadata } from 'next';
import { DeleteAccountPage } from '@/components/DeleteAccountPage';
import { segmentLocale, type PathSegment } from '@/i18n/path-locales';
import { publicMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: PathSegment }> }): Promise<Metadata> {
  return publicMetadata('delete-account', segmentLocale((await params).locale));
}

export default function LocaleDeleteAccountPage() { return <DeleteAccountPage />; }
