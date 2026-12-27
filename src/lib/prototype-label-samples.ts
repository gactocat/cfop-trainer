// PROTOTYPE ONLY, never for main: a few own labels to try choosing cases with,
// put in once per list on a device that has none (a preview has no accounts).

import type { CaseLabels } from '@/hooks/useCaseLabels';
import type { Practice } from '@/types/practice';

const DONE_KEY = 'cfop:prototype-label-samples:v1';
const f2l = (...numbers: number[]) => numbers.map((number) => `F2L-${number}`);
const oll = (...numbers: number[]) => numbers.map((number) => `OLL-${number}`);
const LONG = '左手で回すと速いけれど、まだ手が覚えていないケース';

const SAMPLES: Record<Practice, { name: string; color: string; icon: string; ids: string[] }[]> = {
  f2l: [
    { name: '繋がったペア', color: 'pink', icon: 'bookmark', ids: f2l(11, 12, 13, 14, 15, 16, 17, 18, 23, 24) },
    { name: LONG, color: 'brown', icon: 'bolt', ids: f2l(5, 9, 22) },
    { name: 'あとで覚える', color: 'olive', icon: 'flag', ids: [] },
  ],
  oll: [
    { name: 'T と P の形', color: 'pink', icon: 'bookmark', ids: oll(31, 32, 33, 43, 44, 45) },
    { name: LONG, color: 'brown', icon: 'bolt', ids: oll(9, 10, 41) },
    { name: 'あとで覚える', color: 'olive', icon: 'flag', ids: [] },
  ],
  pll: [
    { name: 'G perm', color: 'pink', icon: 'bookmark', ids: ['Ga', 'Gb', 'Gc', 'Gd'] },
    { name: LONG, color: 'brown', icon: 'bolt', ids: ['F', 'V'] },
    { name: 'あとで覚える', color: 'olive', icon: 'flag', ids: [] },
  ],
};

/** Once per list and device: deleted, they stay deleted. */
export function putInSamples(practice: Practice, { labels, create }: CaseLabels): void {
  try {
    const done = (localStorage.getItem(DONE_KEY) ?? '').split(' ');
    if (done.includes(practice)) return;
    localStorage.setItem(DONE_KEY, [...done, practice].join(' ').trim());
  } catch { return; }
  if (labels.some((label) => label.kind === 'own')) return;
  for (const { name, ids, ...look } of SAMPLES[practice]) create(name, look, ids);
}
