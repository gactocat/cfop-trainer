'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useT, type Translator } from '@/hooks/useT';
import { type CaseSet, LEARNED, LEARNING } from '@/lib/case-sets';
import { getServerSetsPrototype, getSetsPrototype, type SetsPrototype, subscribeSetsPrototype } from '@/lib/case-sets-prototype';

/** The prototype's choices (lib/case-sets-prototype.ts). */
export const useSetsPrototype = (): SetsPrototype => useSyncExternalStore(subscribeSetsPrototype, getSetsPrototype, getServerSetsPrototype);

/** The translator, with the word for a set filled in, and a set's name. */
export function useSetWords(): { t: Translator['t']; tn: Translator['tn']; setName: (set: CaseSet) => string } {
  const { t, tn } = useT();
  const { word } = useSetsPrototype();
  return useMemo(() => {
    const [Set, Sets] = [t(`sets.word.${word}_one`), t(`sets.word.${word}_other`)];
    const words = { Set, Sets, set: Set.toLowerCase(), sets: Sets.toLowerCase() };
    return {
      t: (key, params) => t(key, { ...words, ...params }),
      tn: (stem, count, params) => tn(stem, count, { ...words, ...params }),
      setName: (set) => (set.id === LEARNING ? t('sets.learning') : set.id === LEARNED ? t('sets.learned') : set.name),
    };
  }, [t, tn, word]);
}
