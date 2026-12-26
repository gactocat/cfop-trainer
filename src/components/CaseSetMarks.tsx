'use client';

import type { ReactNode } from 'react';
import { useSetsPrototype, useSetWords } from '@/hooks/useSetWords';
import type { CaseSet, SetColor, SetGlyph } from '@/lib/case-sets';

/** The sets' icons, in the app's line style, simple enough to read at 16 px. */
const GLYPHS: Record<SetGlyph, ReactNode> = {
  book: <path d="M12 6.5C10 5 7 4.5 2.5 4.5V18c4.5 0 7.5.5 9.5 2 2-1.5 5-2 9.5-2V4.5C17 4.5 14 5 12 6.5zM12 6.5V20" />,
  cap: <path d="M12 4.5 22 9.5 12 14.5 2 9.5zM6 12v4.5c0 1.5 3 3 6 3s6-1.5 6-3V12M22 9.5v6" />,
  steps: <path d="M3 19.5h6.5v-7H16v-7h5" />,
  bookmark: <path d="M18.5 21 12 16.5 5.5 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2z" />,
  flag: <path d="M5 21.5V4c4.5-2.5 8.5 2.5 14.5 0v10.5c-6 2.5-10-2.5-14.5 0" />,
  heart: <path d="M12 20.5C5.5 16 2.5 12.5 2.5 8.8A4.9 4.9 0 0 1 12 6.8a4.9 4.9 0 0 1 9.5 2c0 3.7-3 7.2-9.5 11.7z" />,
  bolt: <path d="M13.5 2.5 4.5 13.5H11l-1 8 9.5-11.5h-6.5z" />,
  eye: <><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.5" /></>,
  target: <><circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="4" /></>,
  flame: <path d="M12.5 2.5c.5 4 6 6.5 6 12a6.5 6.5 0 0 1-13 0c0-2.5 1-4 2.5-5.5.2 1.8.9 2.8 2 3.3-.3-3.8.3-7.3 2.5-9.8z" />,
  gem: <path d="M7 4h10l4.5 5.5L12 20.5 2.5 9.5zM2.5 9.5h19" />,
};

// Literal class names, so Tailwind finds them. Each is 3:1 or more on a card
// in its theme; `ON_CHOSEN`, on a chosen chip, which is dark in the light
// theme and light in the dark one; on a disc, the white icon is too.
const TEXT: Record<SetColor, string> = {
  violet: 'text-[#7c3aed] dark:text-[#a78bfa]', pink: 'text-[#c026d3] dark:text-[#e879f9]', cyan: 'text-[#0e7490] dark:text-[#22d3ee]',
  brown: 'text-[#8a5a3c] dark:text-[#c49a7c]', gray: 'text-[#64748b] dark:text-[#94a3b8]',
};
const ON_CHOSEN: Record<SetColor, string> = {
  violet: 'text-[#a78bfa] dark:text-[#7c3aed]', pink: 'text-[#e879f9] dark:text-[#a21caf]', cyan: 'text-[#22d3ee] dark:text-[#0e7490]',
  brown: 'text-[#c49a7c] dark:text-[#8a5a3c]', gray: 'text-[#94a3b8] dark:text-[#475569]',
};
const DISC: Record<SetColor, string> = {
  violet: 'bg-[#7c3aed] dark:bg-[#8b5cf6]', pink: 'bg-[#c026d3]', cyan: 'bg-[#0e7490] dark:bg-[#0a83a3]',
  brown: 'bg-[#8a5a3c] dark:bg-[#a0704f]', gray: 'bg-[#64748b] dark:bg-[#718096]',
};
export const SET_FILL = DISC;

/** A set's icon in its colour, or white on a disc of it (the prototype's `marks`). 20 px tall either way. */
export function SetMark({ look, onChosen = false }: { look: { color: SetColor | null; icon: SetGlyph }; onChosen?: boolean }) {
  const { marks } = useSetsPrototype();
  const disc = marks === 'disc' && look.color !== null;
  return (
    <span aria-hidden className={`inline-flex h-5 shrink-0 items-center justify-center ${disc ? `w-5 rounded-full text-white ${DISC[look.color!]}` : `w-4 ${look.color ? (onChosen ? ON_CHOSEN : TEXT)[look.color] : ''}`}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={disc ? 2.5 : 2.25} strokeLinecap="round" strokeLinejoin="round" className={disc ? 'size-[13px]' : 'size-4'}>
        {GLYPHS[look.icon]}
      </svg>
    </span>
  );
}

/** Three marks at most, then how many more there are. */
const SHOWN = 3;

/** The sets a case is in, as marks in a row as tall as a card's name: a fact, never pressed by itself. Nothing for a 2-look set. */
export function CaseSetMarks({ sets, caseId }: { sets: readonly CaseSet[]; caseId: string }) {
  const { tn, setName } = useSetWords();
  const its = sets.filter((set) => set.kind !== 'fixed' && set.ids.includes(caseId));
  if (its.length === 0) return null;
  const names = its.map(setName).join(', ');
  const more = its.length - SHOWN;
  return (
    <span data-ui="CaseSetMarks" role="img" aria-label={names} title={names} className="flex h-5 shrink-0 items-center gap-1">
      {its.slice(0, SHOWN).map((set) => <SetMark key={set.id} look={set} />)}
      {more > 0 && <span title={tn('sets.more', more)} className="text-[11px] font-medium leading-none tabular-nums text-zinc-500 dark:text-zinc-400">+{more}</span>}
    </span>
  );
}
