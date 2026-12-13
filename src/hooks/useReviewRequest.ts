'use client';

import { useEffect } from 'react';
import { askForReviewAfterPb, cancelReviewRequest, noteResult } from '@/lib/review-store';

/**
 * The iOS app's review request (lib/review-store.ts) for the result `key`
 * on screen (null for none): counted once, and after a PB that is not a
 * DNF the review is asked for in a moment, when allowed. Nothing on the
 * website.
 */
export function useReviewRequest(key: string | number | null, pb: boolean, dnf: boolean): void {
  useEffect(() => {
    if (key !== null) noteResult(String(key), dnf);
    // Counted when it first shows; a penalty set later does not count it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (key === null) return;
    if (pb && !dnf) askForReviewAfterPb(String(key));
    else cancelReviewRequest();
  }, [key, pb, dnf]);
}
