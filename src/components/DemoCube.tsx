'use client';

import { useEffect } from 'react';
import { useDemoCube } from '@/lib/demo-cube';
import { getSnapshot as getCube } from '@/lib/smart-cube-store';
import { getHints, type TestCubeHintKind } from '@/lib/test-cube-hints';
import type { TestCubePace } from '@/lib/test-cube-pace-store';
import { connectTestCube, getSnapshot as getTestCube, runTestCubeHint, solveTestCubeWithCfop, stopRun } from '@/lib/test-cube-store';

// TRIAL ONLY, never to be released (lib/demo-cube.ts says how to take it out): a made-up smart cube that
// connects, scrambles, solves and waits at the result by itself, for trying the screens where none can be connected.
// It is the checks' cube (lib/test-cube-store.ts), so all from its packets on is the code a real one runs.

/** How long after the timer's page opens it connects, and after it was disconnected there. */
const CONNECT_MS = 2000;
const AGAIN_MS = 6000;
/** About three turns a second, as a scramble is followed; a practice's algorithm as it is made. */
const SCRAMBLE_GAP_MS = 333;
const SOLUTION_GAP_MS = 230;
/** What it waits for at each moment: before the scramble, looking at the cube (a whole solve, a case), and once it was cut short. */
const WAIT = { rest: 800, solve: 3000, case: 1600, stuck: 1500 };
/** A solve of 12 to 15 s. */
const PACE: TestCubePace = {
  cross: { tps: 5, recogMs: 0 }, f2l: { tps: 5.6, recogMs: 450 }, oll: { tps: 6, recogMs: 600 }, pll: { tps: 6.5, recogMs: 700 }, human: 'mild', method: 'f2l',
};

function drive(): () => void {
  let frame: HTMLElement | null = null;
  let moment = '';
  let since = performance.now();
  let connected = false;
  const tick = () => {
    const now = performance.now();
    const shown = [...document.querySelectorAll<HTMLElement>('[data-ui="SolveFrame"][data-motion]')].find((one) => one.offsetWidth > 0) ?? null;
    if (shown !== frame) {
      // Another page: what was under way was the last one's.
      stopRun();
      frame = shown;
      since = now;
    }
    const cube = getCube();
    const { run, solving } = getTestCube();
    const stage = frame?.dataset.stage;
    const at = `${stage} ${cube.status} ${run !== null || solving}`;
    if (at !== moment) {
      moment = at;
      since = now;
    }
    if (!frame || run || solving || document.querySelector('[data-app-overlay]')) return;
    const waited = (ms: number) => now - since >= ms;
    const offered = (kind: TestCubeHintKind) => getHints().find((hint) => hint.kind === kind);
    if (cube.status !== 'connected') {
      if (cube.status === 'idle' && stage === 'rest' && waited(connected ? AGAIN_MS : CONNECT_MS)) void connectTestCube();
      return;
    }
    connected = true;
    const practice = frame.dataset.practice !== undefined;
    if (stage === 'rest') {
      const hint = offered('scramble') ?? offered('setup');
      if (hint && waited(WAIT.rest)) runTestCubeHint(hint, SCRAMBLE_GAP_MS);
    } else if (stage === 'armed' || stage === 'inspection') {
      const hint = practice ? offered('solution') : undefined;
      if (!waited(practice ? WAIT.case : WAIT.solve)) return;
      if (hint) runTestCubeHint(hint, SOLUTION_GAP_MS);
      else void solveTestCubeWithCfop('auto', PACE);
    } else if (stage === 'timing' && waited(WAIT.stuck)) void solveTestCubeWithCfop('auto', PACE);
  };
  const timer = setInterval(tick, 100);
  return () => { clearInterval(timer); stopRun(); };
}

export function DemoCube() {
  const on = useDemoCube();
  useEffect(() => (on ? drive() : undefined), [on]);
  if (!on) return null;
  return (
    <p data-ui="DemoCube" lang="ja" className="pointer-events-none fixed bottom-0 left-1/2 z-30 -translate-x-1/2 rounded-full bg-background/90 px-item text-note leading-4 whitespace-nowrap text-faint">
      見本のスマートキューブが動いています
    </p>
  );
}
