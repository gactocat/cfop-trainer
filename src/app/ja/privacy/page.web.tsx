import { PublicPage } from '@/components/PublicPage';
import { JA_PUBLIC_PAGE } from '@/i18n/ja-pages';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

const { title, description } = JA_PUBLIC_PAGE.privacy;

export const metadata = pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path: '/privacy', locale: 'ja' });

export default function JaPrivacyPage() { return <PublicPage kind="privacy" />; }
