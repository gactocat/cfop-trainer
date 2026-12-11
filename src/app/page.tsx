import { LandingPage } from '@/components/LandingPage';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

export const metadata = pageMetadata({
  title: `${SITE_NAME} – F2L, OLL and PLL Algorithms and a Speedcubing Timer`,
  description: 'Free CFOP speedcubing practice: every F2L, OLL and PLL case with its algorithms, random case drills, a solve timer with stage splits, and smart cube support.',
  path: '/',
});

export default function HomePage() {
  return <LandingPage />;
}
