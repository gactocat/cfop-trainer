import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ConnectUxMockups } from './ConnectUxMockups';

// Served only by `next dev`: mockups of the smart cube connection's screens
// for the connection UX study (2026-12-19). Static, not wired to the store,
// and its text is not translated. Never merged into main.
export const metadata: Metadata = {
  title: 'Connect UX mockups',
  robots: { index: false, follow: false },
};

export default function ConnectUxPage() {
  return <Suspense><ConnectUxMockups /></Suspense>;
}
