// The top page's entries, in groups: the algorithms of each CFOP stage, and
// solves from a scramble: Full Solve, then the cross, F2L and the last layer
// on their own (SOLVE_MODE_ENTRIES, from lib/solve/solve-modes.ts). Full
// Solve takes the whole row of its group, in the same colours. A solve's
// tile writes the first word of its name large and "solve" small under it,
// so the group does not read "Solve" four times over. An algorithm's tile
// writes its case count the same way ("41 cases"), in lower-case English in
// every language.

import type { MessageKey } from '@/i18n/messages';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { SOLVE_MODE, SOLVE_MODES, type SolveMode } from '@/lib/solve/solve-modes';

/** What the entry's cube drawing highlights: a stage's stickers (the cross, the first two layers, the last layer), or the whole cube. */
export type HomeEntryArt = 'f2l' | 'oll' | 'pll' | 'solve' | 'cross';

export interface HomeEntry {
  id: string;
  href: string;
  name: string;
  /** A smaller word under the name, lower case: a solve's "solve" (`name` is then the name's first word), or an algorithm set's case count. */
  sub?: string;
  art: HomeEntryArt;
  /** Takes the whole row of its group (the same tile otherwise). */
  wide?: boolean;
  /** Drills: the CFOP stage it trains; the group shows a row for each, in DRILL_STAGES' order (one without, last). */
  stage?: DrillStage;
}

/** The stages the Drills group's rows follow, the solve's order. */
export type DrillStage = 'cross' | 'f2l' | 'll';
export const DRILL_STAGES: readonly DrillStage[] = ['cross', 'f2l', 'll'];

export interface HomeGroup {
  id: 'algorithms' | 'solve' | 'drills';
  title: MessageKey;
  entries: readonly HomeEntry[];
  /** Shown only while developer mode is on (a sample being tried out). */
  dev?: boolean;
}

// The last layer lights up as PLL's drawing does: the top face and the top
// row of the sides.
const MODE_ART: Record<SolveMode, HomeEntryArt> = { cfop: 'solve', cross: 'cross', f2l: 'f2l', ll: 'pll' };

/** An entry for each kind of solve (lib/solve/solve-modes.ts), Full Solve first and wide. */
export const SOLVE_MODE_ENTRIES: readonly HomeEntry[] = SOLVE_MODES.map((mode) => ({
  id: mode,
  href: SOLVE_MODE[mode].href,
  name: SOLVE_MODE[mode].word,
  sub: SOLVE_MODE[mode].label.slice(SOLVE_MODE[mode].word.length).trim().toLowerCase(),
  art: MODE_ART[mode],
  ...(mode === 'cfop' ? { wide: true } : {}),
}));

const cases = (ids: readonly string[]) => `${ids.length} cases`;

export const HOME_GROUPS: readonly HomeGroup[] = [
  {
    id: 'algorithms',
    title: 'landing.group.algorithms',
    entries: [
      { id: 'f2l', href: '/f2l', name: 'F2L', sub: cases(F2L_IDS), art: 'f2l' },
      { id: 'oll', href: '/oll', name: 'OLL', sub: cases(OLL_IDS), art: 'oll' },
      { id: 'pll', href: '/pll', name: 'PLL', sub: cases(PLL_IDS), art: 'pll' },
    ],
  },
  { id: 'solve', title: 'landing.group.solve', entries: SOLVE_MODE_ENTRIES },
  // Drills that repeat one skill (docs/drills.md): developer mode only for
  // now. The group shows the advice from the user's records first, then a
  // row for each stage (`stage`), so more drills keep it in order.
  {
    id: 'drills',
    title: 'drills.group',
    dev: true,
    entries: [
      { id: 'cross-plan', href: '/drills/cross-plan', name: 'Cross', sub: 'planning', art: 'cross', stage: 'cross' },
      { id: 'color-neutral', href: '/drills/color-neutral', name: 'Cross', sub: 'color neutral', art: 'cross', stage: 'cross' },
      { id: 'f2l-lookahead', href: '/drills/f2l-lookahead', name: 'F2L', sub: 'lookahead', art: 'f2l', stage: 'f2l' },
      { id: 'f2l-slots', href: '/drills/f2l-slots', name: 'F2L', sub: '4 slots', art: 'f2l', stage: 'f2l' },
      { id: 'pll-2side', href: '/drills/pll-2side', name: 'PLL', sub: '2-side', art: 'pll', stage: 'll' },
      { id: 'auf', href: '/drills/auf', name: 'AUF', sub: 'prediction', art: 'pll', stage: 'll' },
      { id: 'alg-repeat', href: '/drills/alg-repeat', name: 'Alg', sub: 'repeat', art: 'oll', stage: 'll' },
    ],
  },
];
