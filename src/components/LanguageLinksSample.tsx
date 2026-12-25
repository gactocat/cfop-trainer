'use client';

import { usePathname } from '@/hooks/useAppNavigation';
import { LANGUAGE_LOOKS, SAMPLE_SWITCH, setLanguageLook, useLanguageLook } from '@/lib/language-links-sample';
import { hasLanguageLinks } from '@/lib/locale-path';

const NAMES = { before: 'Now', a: 'A', b: 'B' } as const;

/** SAMPLE ONLY: changes between today's page and the two looks, at the right edge. Take out with lib/language-links-sample.ts. */
export function LanguageLinksSample() {
  const path = usePathname();
  const look = useLanguageLook();
  if (!SAMPLE_SWITCH || !hasLanguageLinks(path)) return null;
  return (
    <div data-ui="LanguageLinksSample" role="radiogroup" aria-label="Sample" data-timer-hide=""
      className="fixed top-1/2 right-[max(0.25rem,env(safe-area-inset-right))] z-30 flex -translate-y-1/2 flex-col gap-0.5 rounded-lg bg-zinc-800 p-0.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-200 dark:text-zinc-900">
      {LANGUAGE_LOOKS.map((value) => (
        <button key={value} type="button" role="radio" aria-checked={value === look} onClick={() => setLanguageLook(value)}
          className={`flex size-10 items-center justify-center rounded-md ${value === look ? 'bg-white text-zinc-900 dark:bg-zinc-900 dark:text-white' : ''}`}>
          {NAMES[value]}
        </button>
      ))}
    </div>
  );
}
