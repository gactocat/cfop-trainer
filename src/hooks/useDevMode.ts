'use client';

import { useSyncExternalStore } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import {
  getCubeLookServerSnapshot, getCubeLookSnapshot, getDevModeServerSnapshot, getDevModeSnapshot, setCubeLook, subscribeCubeLook, getTimePercentsServerSnapshot, getTimePercentsSnapshot, setDevModeEnabled, setTimePercent,
  subscribeDevMode, subscribeTimePercents,
} from '@/lib/dev-mode/dev-mode-settings';
import { getDeveloperServerSnapshot, getDeveloperSnapshot, subscribeDeveloper } from '@/lib/dev-mode/developer-store';

/**
 * Developer mode: `developer` when the signed-in account is one (only then is
 * the setting shown), `active` when it is also turned on here; `known` once
 * the database has answered for the account (or there is no account).
 * `timePercents` are the scales recognition and execution are shown at while it is active,
 * `cubeLook` the cubes' look (cube-look.ts).
 */
export function useDevMode() {
  const { userId, mode } = usePersistence();
  const answer = useSyncExternalStore(subscribeDeveloper, getDeveloperSnapshot, getDeveloperServerSnapshot);
  const enabled = useSyncExternalStore(subscribeDevMode, getDevModeSnapshot, getDevModeServerSnapshot);
  const timePercents = useSyncExternalStore(subscribeTimePercents, getTimePercentsSnapshot, getTimePercentsServerSnapshot);
  const cubeLook = useSyncExternalStore(subscribeCubeLook, getCubeLookSnapshot, getCubeLookServerSnapshot);
  const signedIn = mode !== 'guest' && !!userId;
  const developer = signedIn && answer.userId === userId && answer.developer;
  const known = mode === 'guest' || (signedIn && answer.userId === userId);
  return { developer, known, enabled, active: developer && enabled, setEnabled: setDevModeEnabled, timePercents, setTimePercent, cubeLook, setCubeLook };
}
