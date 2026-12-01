import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ShareImages } from './ShareImages';

// Served only by `next dev`: mock-ups of a solve's result as an image to
// share, drawn with the app's own parts and captured as PNGs. A throwaway
// tool, so its text is not translated.
export const metadata: Metadata = {
  title: 'Share image variants',
  robots: { index: false, follow: false },
};

export default function ShareImagePage() {
  return (
    <Suspense fallback={null}>
      <ShareImages />
    </Suspense>
  );
}
