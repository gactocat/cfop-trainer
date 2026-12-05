'use client';

// COMPARE ONLY: every slot's two colours under each way of marking a pair.
import { CaseBadge, NameUnderline, type F2LVariant, type UnderlineLook } from '@/components/SolveStages';
import { JoinedColours } from '@/components/CubeColourMark';
import type { CubeColour } from '@/lib/smart-cube/holding';

const PAIRS: [CubeColour, CubeColour][] = [
  ['red', 'green'], ['green', 'orange'], ['orange', 'blue'], ['blue', 'red'],
  ['white', 'red'], ['green', 'white'], ['yellow', 'orange'], ['blue', 'yellow'],
  ['white', 'green'], ['yellow', 'red'],
];
type Col = { label: string; chip?: F2LVariant; line?: UnderlineLook };
const COLS: Col[] = [
  { label: 'squares' }, { label: 'E', chip: 'E' },
  { label: 'F 2px', line: 'thin' }, { label: 'F 3px', line: 'plain' }, { label: 'F 3px+frame', line: 'ring' },
];

export default function Page() {
  return (
    <div className="flex flex-col gap-3 bg-surface-inset p-3">
      <div className="grid grid-cols-[2.5rem_repeat(5,6rem)] items-center gap-x-2 gap-y-3 text-[11px] text-zinc-500">
        <span />{COLS.map((c) => <span key={c.label}>{c.label}</span>)}
        {PAIRS.map((p) => (
          <div key={p.join()} className="contents">
            <span>{p[0].slice(0, 1).toUpperCase()}{p[1].slice(0, 1).toUpperCase()}</span>
            {COLS.map((c) => (
              <span key={c.label} className="flex">
                {c.line ? <span className="relative inline-block text-sm font-medium text-zinc-800 dark:text-zinc-100">F2L1<NameUnderline colours={p} look={c.line} /></span>
                  : c.chip ? <CaseBadge met={{ stage: 'f2l2', id: 'F2L-17' }} colours={p} variant={c.chip} />
                  : <JoinedColours colours={p} />}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
