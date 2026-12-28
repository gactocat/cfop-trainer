'use client';

import { useSyncExternalStore } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import {
  getDevModeServerSnapshot, getDevModeSnapshot, getTimePercentsServerSnapshot, getTimePercentsSnapshot, setDevModeEnabled, setTimePercent,
  subscribeDevMode, subscribeTimePercents,
} from '@/lib/dev-mode/dev-mode-settings';
import { getRecogStudy, getRecogStudyServer, subscribeRecogStudy } from '@/lib/recog-study';
import { getDeveloperServerSnapshot, getDeveloperSnapshot, subscribeDeveloper } from '@/lib/dev-mode/developer-store';

/**
 * Developer mode: `developer` when the signed-in account is one (only then is
 * the setting shown), `active` when it is also turned on here; `known` once
 * the database has answered for the account (or there is no account).
 * `timePercents` are the scales recognition and execution are shown at while it is active.
 */
export function useDevMode() {
  const { userId, mode } = usePersistence();
  const answer = useSyncExternalStore(subscribeDeveloper, getDeveloperSnapshot, getDeveloperServerSnapshot);
  const enabled = useSyncExternalStore(subscribeDevMode, getDevModeSnapshot, getDevModeServerSnapshot);
  const timePercents = useSyncExternalStore(subscribeTimePercents, getTimePercentsSnapshot, getTimePercentsServerSnapshot);
  const signedIn = mode !== 'guest' && !!userId;
  // Study only: a preview has no accounts, so its 見本 opens what a developer sees (lib/recog-study.ts).
  const study = useSyncExternalStore(subscribeRecogStudy, getRecogStudy, getRecogStudyServer).samples;
  const developer = study || (signedIn && answer.userId === userId && answer.developer);
  const known = mode === 'guest' || (signedIn && answer.userId === userId);
  return { developer, known, enabled, active: study || (developer && enabled), study, setEnabled: setDevModeEnabled, timePercents, setTimePercent };
}
