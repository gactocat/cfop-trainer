'use client';

// Prototype (practice-timeline-time): example attempts for the result's
// timelines. ?practice=pll|oll|f2l|pause, ?cube=0 without a smart cube,
// ?pv=b1|b2|b3 (read by the result itself; none is a2).

import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { getOLLDefinition } from '@/data/oll-definitions';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import { invertAlg } from '@/lib/invert-alg';
import type { PracticeResult } from '@/lib/practice-log';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import type { CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { PracticeResultView } from './PracticeResult';
import { SolveFrame } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { buttonClass } from './ui';

const HOLDING: CubeHolding = 'yellow-blue';

type Example = 'pll' | 'oll' | 'f2l' | 'pause';

// A T Perm (15 moves) finished with an AUF the algorithm does not have, an
// OLL 17 (14) with a pause at its U2, an F2L 37 (17) with pauses at two
// regrips and an AUF after it, and a Y Perm (17) stopped for 0.6 s halfway.
const EXAMPLES: Record<Example, { practice: TrainerPractice; caseId: string; name: string; solution: string; extra: string; recog: number; pace: { move: number; pauses: Record<number, number> }; seconds: number }> = {
  pll: { practice: 'pll', caseId: 'T', name: PLL_DEFINITIONS.T.name, solution: "R U R' U' R' F R2 U' R' U' R U R' F'", extra: "U'", recog: 920, pace: { move: 78, pauses: { 4: 240, 7: 160, 13: 120 } }, seconds: 1.62 },
  oll: { practice: 'oll', caseId: 'OLL-17', name: getOLLDefinition('OLL-17')?.name ?? 'OLL 17', solution: "U R U R' U R' F R F' U2 R' F R F'", extra: '', recog: 640, pace: { move: 72, pauses: { 5: 90, 9: 260 } }, seconds: 1.38 },
  f2l: { practice: 'f2l', caseId: 'F2L-37', name: 'F2L 37', solution: "U2 R' F R F' R U' R' U R U' R' U2 R U' R'", extra: "U'", recog: 1180, pace: { move: 95, pauses: { 2: 180, 6: 320, 12: 140 } }, seconds: 1.92 },
  pause: { practice: 'pll', caseId: 'Y', name: PLL_DEFINITIONS.Y.name, solution: "F R U' R' U' R U R' F' R U R' U' R' F R F'", extra: '', recog: 1050, pace: { move: 85, pauses: { 3: 110, 9: 620, 14: 180 } }, seconds: 2.35 },
};

function exampleResult(example: Example, withCube: boolean): PracticeResult {
  const e = EXAMPLES[example];
  const cube = withCube ? exampleCubeSolve({
    holding: HOLDING, setup: invertAlg(`${e.solution} ${e.extra}`.trim()), solution: e.solution, extra: e.extra, recognitionMs: e.recog, pace: e.pace,
  }) : null;
  const replay = practiceReplay({ holding: HOLDING, solution: e.solution, seconds: e.seconds, recognitionMs: null, cube });
  const moveCount = replay?.moves.length ?? null;
  const seconds = cube ? cube.executionMs / 1000 : e.seconds;
  return {
    key: 1, caseId: e.caseId, name: e.name, solution: e.solution, seconds,
    recognitionMs: cube ? e.recog : null, moveCount, tps: moveCount === null ? null : Math.round((moveCount / seconds) * 100) / 100,
    undone: false, at: 0, cube,
  };
}

function PreviewActions() {
  const { t } = useT();
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={buttonClass('secondary')}>{t('solve.result.retry')}</button>
      <button type="button" className={buttonClass('primary')}>{t('trainer.noScramble.next')}</button>
    </div>
  );
}

function Preview() {
  const { t } = useT();
  const query = useSearchParams();
  const example = (['pll', 'oll', 'f2l', 'pause'].includes(query.get('practice') ?? '') ? query.get('practice') : 'pll') as Example;
  const withCube = query.get('cube') !== '0';
  const result = useMemo(() => exampleResult(example, withCube), [example, withCube]);
  return (
    <SolveScale value>
      <SolveFrame label={t('practice.screen.result')} className="wide:max-w-6xl" cube={null} cubeSize="hidden"
        head={<PracticeResultView practice={EXAMPLES[example].practice} holding={HOLDING} result={result} actions={<PreviewActions />} />} />
    </SolveScale>
  );
}

export function PracticeResultPreview() {
  const mounted = useMounted();
  if (!mounted) return null;
  return <Suspense fallback={null}><Preview /></Suspense>;
}
