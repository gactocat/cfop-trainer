'use client';

import { useMemo } from 'react';
import { getPllDefinition } from '@/data/pll-definitions';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { useAlgorithms } from '@/hooks/useAlgorithms';
import { useOpenedWithCases } from '@/hooks/useCaseLabels';
import { usePllRandomSelection } from '@/hooks/usePllRandomSelection';
import { splitAuf } from '@/lib/auf-from-algorithm';
import type { CaseTimes, TimeScope } from '@/lib/practice-log';
import { practiceTimes } from '@/lib/practice-times';
import { averageOfN, bestSeconds } from '@/lib/stats';
import { PLL_IDS, type AlgorithmRecord, type PllId } from '@/types/pll';
import { LastLayerRandomTrainer } from './LastLayerRandomTrainer';

const nameFor = (id: PllId) => getPllDefinition(id)?.name ?? id;

// Saves each solve to the times of the algorithm it was solved with.
function usePllTimes(scope: TimeScope) {
  const { all, add, addTime, removeTime } = useAlgorithms();
  return useMemo(() => practiceTimes({
    scope, records: all, caseOf: (r) => r.pllId, addTime, removeTime,
    register: (caseId, used) => add({ pllId: caseId as PllId, auf: used.auf, algorithm: used.algorithm }),
  }), [scope, all, add, addTime, removeTime]);
}

export function RandomTrainer() {
  const { starredFor } = useAlgorithms();
  useOpenedWithCases('pll');
  const { selected } = usePllRandomSelection();
  const times = usePllTimes('random');
  return <LastLayerRandomTrainer
    practice="pll" ids={PLL_IDS} selected={selected} times={times}
    algorithmFor={(id) => {
      const star = starredFor(id);
      if (star) return star;
      const { auf, rest } = splitAuf(PRESET_ALGORITHMS[id][0]);
      return { auf, algorithm: rest };
    }}
    nameFor={nameFor}
  />;
}

// Practice of one algorithm from its case page: the same trainer with a
// single case, timed into that algorithm's times.
export function PllCaseTrainer({ record }: { record: AlgorithmRecord }) {
  const { id, pllId, auf, algorithm, times } = record;
  const ids = useMemo(() => [pllId], [pllId]);
  const selected = useMemo(() => new Set([pllId]), [pllId]);
  const saveTo = usePllTimes('case');
  const caseTimes = useMemo<CaseTimes>(() => ({
    best: bestSeconds(times),
    ao5: averageOfN(times, 5),
    count: times.length,
  }), [times]);
  return <LastLayerRandomTrainer
    practice="pll" ids={ids} selected={selected} times={saveTo} caseTimes={caseTimes}
    algorithmFor={() => ({ id, auf, algorithm })}
    nameFor={nameFor}
  />;
}
