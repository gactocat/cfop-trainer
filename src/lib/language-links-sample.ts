import { useSyncExternalStore } from 'react';

// SAMPLE ONLY, to be taken out with LanguageLinksSample.tsx: which look the
// languages at the pages' foot have, kept in this browser.
// NEXT_PUBLIC_LANGUAGE_LINKS=a or b builds one look without the switch.
export const LANGUAGE_LOOKS = ['before', 'a', 'b'] as const;
export type LanguageLook = (typeof LANGUAGE_LOOKS)[number];

const KEY = 'cfop:sample-language-links';
const fixed = process.env.NEXT_PUBLIC_LANGUAGE_LINKS as LanguageLook | undefined;
export const SAMPLE_SWITCH = !fixed && process.env.NEXT_PUBLIC_NATIVE_APP !== '1';
const FIRST: LanguageLook = fixed || 'a';
const listeners = new Set<() => void>();

function read(): LanguageLook {
  if (!SAMPLE_SWITCH) return FIRST;
  try {
    const kept = localStorage.getItem(KEY) as LanguageLook | null;
    return kept && LANGUAGE_LOOKS.includes(kept) ? kept : FIRST;
  } catch { return FIRST; }
}

export function setLanguageLook(look: LanguageLook) {
  try { localStorage.setItem(KEY, look); } catch { /* Private mode: not kept. */ }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useLanguageLook(): LanguageLook {
  return useSyncExternalStore(subscribe, read, () => FIRST);
}
