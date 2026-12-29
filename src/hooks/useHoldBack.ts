'use client';

import { useEffect } from 'react';
import { holdBack } from '@/lib/back-stack';

/** While `on`, Android's back button and gesture leave no page: a solve is being timed (its inspection too), or a finger holds to start. */
export function useHoldBack(on: boolean): void {
  useEffect(() => (on ? holdBack() : undefined), [on]);
}
