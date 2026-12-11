import { PublicPage } from '@/components/PublicPage';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

export const metadata = pageMetadata({
  title: `Support | ${SITE_NAME}`,
  description: 'Help with CFOP Trainer: questions, problems and requests, and how to reach the developer.',
  path: '/support',
});

export default function SupportPage() { return <PublicPage kind="support" />; }
