import { LicensesPage } from '@/components/LicensesPage';
import { licensesContent } from '@/lib/licenses/licenses';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

export const metadata = pageMetadata({
  title: `Licenses | ${SITE_NAME}`,
  description: 'The open source code and fonts CFOP Trainer uses, with their licenses.',
  path: '/licenses',
  index: false,
});

export default function Licenses() { return <LicensesPage {...licensesContent()} />; }
