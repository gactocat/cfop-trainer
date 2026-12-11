import { PublicPage } from '@/components/PublicPage';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

export const metadata = pageMetadata({
  title: `Privacy Policy | ${SITE_NAME}`,
  description: 'What CFOP Trainer keeps on your device and in an account, what it measures, and how to delete it.',
  path: '/privacy',
});

export default function PrivacyPage() { return <PublicPage kind="privacy" />; }
