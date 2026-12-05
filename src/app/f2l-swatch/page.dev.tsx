'use client';

// COMPARE ONLY: every slot's two colours under each way of marking a pair's chip.
import { CaseBadge, type F2LVariant } from '@/components/SolveStages';
import { JoinedColours } from '@/components/CubeColourMark';
import type { CubeColour } from '@/lib/smart-cube/holding';

const PAIRS: [CubeColour, CubeColour][] = [
  ['red', 'green'], ['green', 'orange'], ['orange', 'blue'], ['blue', 'red'],
  ['white', 'red'], ['green', 'white'], ['yellow', 'orange'], ['blue', 'yellow'],
  ['white', 'green'], ['yellow', 'red'],
];
const VARIANTS: F2LVariant[] = ['now', 'B', 'C', 'D', 'E'];

export default function Page() {
  return (
    <div className="flex flex-col gap-3 bg-surface-inset p-3">
      <div className="grid grid-cols-[2.5rem_repeat(5,5.5rem)] items-center gap-x-2 gap-y-2.5 text-[11px] text-zinc-500">
        <span />{VARIANTS.map((v) => <span key={v}>{v === 'now' ? 'colours' : v}</span>)}
        {PAIRS.map((p) => (
          <div key={p.join()} className="contents">
            <span>{p[0].slice(0, 1).toUpperCase()}{p[1].slice(0, 1).toUpperCase()}</span>
            {VARIANTS.map((v) => (
              <span key={v} className="flex">
                {v === 'now' ? <JoinedColours colours={p} /> : <CaseBadge met={{ stage: 'f2l2', id: 'F2L-17' }} colours={p} variant={v} />}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
