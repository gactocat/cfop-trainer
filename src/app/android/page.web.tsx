import { AndroidTestersPage } from '@/components/AndroidTesters';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

// SAMPLE (lib/android-testers.ts). On the website only.
export const metadata = pageMetadata({
  title: `Test the Android app | ${SITE_NAME}`,
  description: 'CFOP Trainer for Android is being made, and testers are wanted: what a tester does, and how to join.',
  path: '/android',
  index: false,
});

export default function Android() { return <AndroidTestersPage />; }
