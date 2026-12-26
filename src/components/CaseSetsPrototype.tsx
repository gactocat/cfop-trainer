'use client';

import { useState } from 'react';
import { CASE_SET_STORES } from '@/hooks/useCaseSets';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { useSetsPrototype } from '@/hooks/useSetWords';
import { useT } from '@/hooks/useT';
import { LEARNED, LEARNING, STATUS_NAMES } from '@/lib/case-sets';
import { setSetsPrototype, type SetsPrototype } from '@/lib/case-sets-prototype';
import { setCaseView } from '@/lib/case-view-store';
import type { SelectionPreset } from '@/lib/selection-presets-store';
import type { Practice } from '@/types/practice';
import { buttonClass, CloseIcon, iconButtonClass, Segmented } from './ui';

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${from + i}`);
const EXAMPLE: Record<Practice, { learning: string[]; learned: string[]; short: string[]; long: string[] }> = {
  oll: { learning: [...range('OLL', 33, 38), 'OLL-2', 'OLL-51'], learned: [...range('OLL', 21, 27), 'OLL-44', 'OLL-45'], short: ['OLL-33', 'OLL-37', 'OLL-45', 'OLL-21'], long: ['OLL-1', 'OLL-2', 'OLL-33', 'OLL-45', 'OLL-57'] },
  pll: { learning: ['Ga', 'Gb', 'Gc', 'Gd', 'V'], learned: ['Ua', 'Ub', 'H', 'Z', 'T', 'Y', 'Jb'], short: ['T', 'Jb', 'F', 'Ua'], long: ['T', 'Ga', 'V', 'Na', 'Nb', 'E'] },
  f2l: { learning: [...range('F2L', 5, 10), 'F2L-31'], learned: range('F2L', 1, 4), short: ['F2L-1', 'F2L-5', 'F2L-9'], long: ['F2L-1', 'F2L-5', 'F2L-31', 'F2L-32'] },
};
const NAMES = {
  ja: { short: '苦手', long: '大会までに回転記号を見ないで回せるようにするケース' },
  en: { short: 'Weak', long: 'Cases to turn without looking at the notation by the competition' },
};
const PRACTICES = ['oll', 'pll', 'f2l'] as const;

/** On this branch only: the open choices, set on the spot, and sets to look at (lib/case-sets-prototype.ts). In English, as developer mode is. */
export function CaseSetsPrototype() {
  const mounted = useMounted();
  const { mode } = usePersistence();
  const { locale } = useT();
  const choices = useSetsPrototype();
  const [open, setOpen] = useState(false);
  if (!mounted || (mode !== 'guest' && mode !== 'account')) return null;
  const names = NAMES[locale === 'ja' ? 'ja' : 'en'];
  const fill = () => {
    const at = new Date().toISOString();
    for (const practice of PRACTICES) {
      const { learning, learned, short, long } = EXAMPLE[practice];
      const store = CASE_SET_STORES[practice];
      const made: SelectionPreset<string>[] = [
        { id: LEARNING, name: STATUS_NAMES[LEARNING], ids: learning, createdAt: at },
        { id: LEARNED, name: STATUS_NAMES[LEARNED], ids: learned, createdAt: at },
        { id: 'example-1', name: names.short, ids: short, createdAt: at, color: 'pink', icon: 'flame' },
        { id: 'example-2', name: names.long, ids: long, createdAt: at, color: 'brown', icon: 'target' },
      ];
      const kept = store.getSnapshot().filter((set) => !made.some(({ id }) => id === set.id));
      store.replaceAll([...made, ...kept]);
    }
  };
  const clear = () => {
    for (const practice of PRACTICES) { CASE_SET_STORES[practice].replaceAll([]); setCaseView(practice, null); }
  };
  const row = <K extends keyof SetsPrototype>(label: string, key: K, options: { value: SetsPrototype[K]; label: string }[]) => (
    <div className="space-y-1">
      <div className="text-xs text-zinc-500 dark:text-zinc-400">{label}</div>
      <Segmented label={label} value={choices[key]} options={options} onChange={(value) => setSetsPrototype({ [key]: value })} />
    </div>
  );
  return (
    <aside data-ui="CaseSetsPrototype" className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-40">
      {open ? (
        <div className="w-[min(19rem,calc(100vw-1.5rem))] space-y-3 rounded-xl border border-dashed border-zinc-400 bg-white p-3 text-sm shadow-xl dark:border-zinc-600 dark:bg-zinc-900">
          <div className="flex items-center justify-between font-semibold">
            Prototype
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className={iconButtonClass()}><CloseIcon /></button>
          </div>
          {row('1. Name', 'word', locale === 'ja'
            ? [{ value: 'set', label: 'セット' }, { value: 'label', label: 'ラベル' }, { value: 'list', label: 'マイリスト' }]
            : [{ value: 'set', label: 'Sets' }, { value: 'label', label: 'Labels' }, { value: 'list', label: 'Lists' }])}
          {row('2. Choosing one in a list', 'picker', [{ value: 'chips', label: 'A Chips' }, { value: 'menu', label: 'B Pull-down' }])}
          {row('3. Icons on the cards', 'marks', [{ value: 'icon', label: 'A Icon' }, { value: 'disc', label: 'B Disc' }])}
          <div className="space-y-1">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">4. Example (Clear empties every set)</div>
            <div className="flex gap-2">
              <button type="button" onClick={fill} className={buttonClass('secondary', 'sm')}>Fill</button>
              <button type="button" onClick={clear} className={buttonClass('secondary', 'sm')}>Clear</button>
            </div>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={`${buttonClass('secondary', 'sm')} border-dashed shadow-md`}>Prototype</button>
      )}
    </aside>
  );
}
