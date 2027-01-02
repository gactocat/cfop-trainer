'use client';

import { useMemo } from 'react';
import { getOLLDefinition } from '@/data/oll-definitions';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { useOLLAlgorithms } from '@/hooks/useOLLAlgorithms';
import { useOpenedWithCases } from '@/hooks/useCaseLabels';
import { useOLLRandomSelection } from '@/hooks/useOLLRandomSelection';
import { splitAuf } from '@/lib/auf-from-algorithm';
import type { CaseTimes, TimeScope } from '@/lib/practice-log';
import { practiceTimes } from '@/lib/practice-times';
import { averageOfN, bestSeconds } from '@/lib/stats';
import { OLL_IDS, type OLLAlgorithmRecord, type OLLId } from '@/types/oll';
import { LastLayerRandomTrainer } from './LastLayerRandomTrainer';

const nameFor = (id: OLLId) => getOLLDefinition(id)?.name ?? id;

// Saves each solve to the times of the algorithm it was solved with.
function useOllTimes(scope: TimeScope) {
  const { all, add, addTime, removeTime } = useOLLAlgorithms();
  return useMemo(() => practiceTimes({
    scope, records: all, caseOf: (r) => r.ollId, addTime, removeTime,
    register: (caseId, used) => add({ ollId: caseId as OLLId, auf: used.auf, algorithm: used.algorithm }),
  }), [scope, all, add, addTime, removeTime]);
}

export function OLLRandomTrainer() {
  const { starredFor } = useOLLAlgorithms();
  useOpenedWithCases('oll');
  const { selected } = useOLLRandomSelection();
  const times = useOllTimes('random');
  return <LastLayerRandomTrainer
    practice="oll" ids={OLL_IDS} selected={selected} times={times}
    algorithmFor={(id) => {
      const star = starredFor(id);
      if (star) return star;
      const { auf, rest } = splitAuf(OLL_PRESET_ALGORITHMS[id][0]);
      return { auf, algorithm: rest };
    }}
    nameFor={nameFor}
  />;
}

// Practice of one algorithm from its case page: the same trainer with a
// single case, timed into that algorithm's times.
export function OLLCaseTrainer({ record }: { record: OLLAlgorithmRecord }) {
  const { id, ollId, auf, algorithm, times } = record;
  const ids = useMemo(() => [ollId], [ollId]);
  const selected = useMemo(() => new Set([ollId]), [ollId]);
  const saveTo = useOllTimes('case');
  const caseTimes = useMemo<CaseTimes>(() => ({
    best: bestSeconds(times),
    ao5: averageOfN(times, 5),
    count: times.length,
  }), [times]);
  return <LastLayerRandomTrainer
    practice="oll" ids={ids} selected={selected} times={saveTo} caseTimes={caseTimes}
    algorithmFor={() => ({ id, auf, algorithm })}
    nameFor={nameFor}
  />;
}
