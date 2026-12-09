'use client';

import { useSyncExternalStore } from 'react';
import { getShownCubeLook, getShownCubeLookServer, subscribeShownCubeLook, type CubeLook } from '@/lib/cube-look';

/** The cubes' look shown now (cube-look.ts): `now` unless developer mode has chosen another. */
export function useCubeLook(): CubeLook {
  return useSyncExternalStore(subscribeShownCubeLook, getShownCubeLook, getShownCubeLookServer);
}
