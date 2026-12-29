'use client';

import { useEffect } from 'react';
import { noteHeadTaken } from '@/lib/head-taken';

/** Tells that the HTML's head tags are React's (lib/head-taken.ts). In a Suspense boundary of its own. */
export function HeadTaken(): null {
  useEffect(noteHeadTaken, []);
  return null;
}
