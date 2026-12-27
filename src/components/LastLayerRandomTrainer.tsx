'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { handTime } from '@/lib/hold-timer';
import { useMounted } from '@/hooks/useMounted';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useNativeTimer } from '@/hooks/useNativeTimer';
import { recordSmartSolve, type SmartSolve } from '@/hooks/useSmartCubeTrainer';
import { useNoScrambleTrainer } from '@/hooks/useNoScrambleTrainer';
import { usePracticeLog } from '@/hooks/usePracticeLog';
import { usePracticeOptions, usePracticeRound, type PracticeRound } from '@/hooks/usePracticeRound';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import { useSmartSetupPractice } from '@/hooks/useSmartSetupPractice';
import { useCubeLinkUp } from '@/hooks/useSmartCube';
import { usePracticeFlavor } from '@/hooks/useTrainerMode';
import { useT } from '@/hooks/useT';
import { usePracticeHolding, usePracticeSettings } from '@/hooks/usePracticeSettings';
import { usePracticeSetup } from '@/hooks/usePracticeSetup';
import { buildPracticeSetup, type LastLayerSetup } from '@/lib/last-layer-setup';
import { aufStartOf, caseOffset } from '@/lib/auf-start';
import { movesPerSecond, solutionMoves } from '@/lib/move-count';
import { saveCubeSolve, type CaseTimes, type PracticeCase, type PracticeTimes, type UsedAlgorithm } from '@/lib/practice-log';
import { timesRecognition } from '@/lib/practice-mode';
import type { LastLayerPractice } from '@/types/practice';
import type { PracticeSettings } from '@/lib/practice-settings-store';
import { pickStaleWeighted } from '@/lib/stale-weighted-pick';
import { guideTurns, remainingGuide } from '@/lib/test-cube-hints';
import { formatSeconds } from '@/lib/stats';
import type { TrainerState } from '@/lib/practice-screen';
import { EmptyLabel } from './CaseLabelMarks';
import { PracticeScreens } from './PracticeScreens';
import { FACE_COLOUR, holdingFrame } from '@/lib/smart-cube/holding';
import { pressStops } from '@/lib/solve/solve-screen';

interface Pick<Id extends string> {
  id: Id;
  /** The algorithm it was drawn with, which its time is saved to. */
  used: UsedAlgorithm;
  setup: LastLayerSetup;
  settings: PracticeSettings;
  // Tells draws apart, so a new draw of the same case gets a new setup.
  draw: number;
  // The round of "each selected case once" it was dealt from, if any.
  round: PracticeRound<Id> | null;
}
interface Props<Id extends string> {
  practice: LastLayerPractice;
  ids: readonly Id[];
  selected: Set<Id>;
  algorithmFor: (id: Id) => UsedAlgorithm;
  nameFor: (id: Id) => string;
  /** Where each solve's time is saved: the algorithm's times. */
  times: PracticeTimes;
  /** Case practice: one case, with the practised algorithm's figures. */
  caseTimes?: CaseTimes;
}

export function LastLayerRandomTrainer<Id extends string>({
  practice, ids, selected, algorithmFor, nameFor, times, caseTimes,
}: Props<Id>) {
  const { t, tn } = useT();
  const { settings } = usePracticeSettings();
  const single = caseTimes !== undefined;
  const [state, setState] = useState<TrainerState>('idle');
  // As the settings and the cube say between cases, kept through an attempt
  // (see usePracticeFlavor). No setup runs on the virtual cube with a smart
  // cube and as the hold timer without one; with setup is guided on the
  // cube with one, and applied by hand without.
  const mode = usePracticeFlavor(state !== 'idle');
  const noScramble = mode === 'no-scramble';
  const smartSetup = mode === 'smart-setup';
  const cubeDriven = noScramble || smartSetup;
  // A setup to make on the cube (by hand or guided), varied between algorithms.
  const inverse = mode === 'inverse' || smartSetup;
  const [current, setCurrent] = useState<Pick<Id> | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const mounted = useMounted();
  const startRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  // A cube-driven practice without a connected cube has nothing to solve, so Space waits.
  const startBlockedRef = useRef(false);

  // This session's solves, in memory only: leaving the page begins a new one.
  const { log, results } = usePracticeLog();
  const latest = results[0];
  const pool = useMemo(() => ids.filter((id) => selected.has(id)), [ids, selected]);
  // Each selected case once (random practice), dealt when switched on.
  const { eachOnce } = usePracticeOptions();
  const round = usePracticeRound({ on: mounted && eachOnce && !single, pool, results, idle: state === 'idle' });
  const complete = round.complete;
  // Cases not solved yet in this session come up more often.
  const lastSolved = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of results) if (!map.has(r.caseId)) map.set(r.caseId, r.at);
    return map;
  }, [results]);

  // Snapshot the solution, settings and offset together. The scramble
  // remains identical from the setup screen through recording the solve.
  const pickRandom = useCallback((): Pick<Id> | null => {
    const id = round.round
      ? round.nextCase
      : pickStaleWeighted(pool.length ? pool : ids, (id) => lastSolved.get(id), Date.now());
    if (id === null) return null;
    const algorithm = algorithmFor(id);
    const offset = caseOffset(aufStartOf(settings), algorithm.auf);
    const setup = buildPracticeSetup(algorithm, offset);
    const used = { id: algorithm.id, auf: algorithm.auf, algorithm: algorithm.algorithm };
    return { id, used, setup, settings, draw: Math.random(), round: round.round };
  }, [round.round, round.nextCase, pool, ids, lastSolved, settings, algorithmFor]);

  const noneSelected = mounted && selected.size === 0;
  const ofLabel = useCaseLabels(practice).chosen !== null;
  // Recognition timed apart from the solve: chosen, and on a smart cube
  // (kept through an attempt with the flavor, so a cube lost mid-attempt
  // still times that one).
  // Case practice has nothing to recognise, so it never times it.
  const recognitionOn = mounted && !single && timesRecognition(mode, settings.measureRecognition === true);

  useEffect(() => {
    if (state !== 'running') return;
    const tick = () => {
      setElapsed((performance.now() - startRef.current) / 1000);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [state]);

  // Refresh only while idle when the selection, the settings or the round
  // change: a change made while a case waits takes effect with a new case
  // (the same case again included).
  if (mounted && state === 'idle' && !noneSelected && !complete &&
      (!current || !selected.has(current.id) || current.settings !== settings || current.round !== round.round)) {
    setCurrent(pickRandom());
  }

  /** `at`: when the timer was let go; now for a start by the cube. */
  const start = useCallback((at = performance.now()) => {
    if (!mounted || noneSelected || complete) return;
    if (!current) {
      const next = pickRandom();
      if (!next) return;
      setCurrent(next);
    }
    startRef.current = at;
    setElapsed(0);
    setState('running');
  }, [pickRandom, mounted, noneSelected, complete, current]);

  // Stop with a time measured elsewhere (the smart cube's clock).
  const stopWith = useCallback((seconds: number) => {
    setElapsed(seconds);
    setState('stopped');
  }, []);

  // Abandon the attempt but keep the case (a reset while timing, Escape, leaving the app).
  const abort = useCallback(() => {
    setState('idle');
    setElapsed(0);
  }, []);

  // On to the next case.
  const next = useCallback(() => {
    setState('idle');
    setElapsed(0);
    setCurrent(null);
  }, []);

  // The same case again: the case drawn stays for the next start.
  const retry = useCallback(() => {
    setState('idle');
    setElapsed(0);
  }, []);

  // Without a cube: stopping records the solve in the session and the
  // algorithm's times at once.
  const stop = useCallback((at: number) => {
    const seconds = handTime(startRef.current, at, performance.now()) / 1000;
    stopWith(seconds);
    if (!current || seconds <= 0) return;
    const moveCount = solutionMoves(current.setup.effectiveAuf, current.setup.body);
    const saved = times.add(current.id, current.used, seconds);
    log.add({
      caseId: current.id,
      name: nameFor(current.id),
      solution: current.setup.solution,
      seconds,
      recognitionMs: null,
      moveCount,
      tps: moveCount === null ? null : movesPerSecond(moveCount, seconds),
      pb: saved?.pb ?? false,
    });
  }, [current, times, log, nameFor, stopWith]);

  // The setup to make, as face turns worked out from the case's state (varied
  // in random practice, so the case cannot be read off it); the plain setup
  // (the algorithm's inverse) only fixes that state.
  const setup = usePracticeSetup(inverse && current
    ? { kind: practice, plain: current.setup.scramble, noise: !single, draw: current.draw }
    : null);

  // With a smart cube, either flow runs from the cube: solves are recorded in
  // this session's log as they stop, and the next case follows on Next.
  const cubeHolding = usePracticeHolding(practice);
  const cubeFlow = {
    practice,
    scramble: current ? current.setup.scramble : null,
    trainerState: state,
    recognition: recognitionOn,
    log,
    describe: () => current && { caseId: current.id, name: nameFor(current.id), solution: current.setup.solution },
    // Each solve also saves its time to the algorithm, with the cube's record of it.
    record: (info: PracticeCase, seconds: number, solve: SmartSolve | null) => saveCubeSolve({
      times, caseId: info.caseId, used: current?.used ?? null, seconds, solve,
      saveSmart: (smart, saved) => recordSmartSolve(smart, info.caseId, saved
        ? { id: saved.timeId, algorithmId: saved.algorithmId, solution: info.solution, seconds, scope: times.scope } : null),
    }),
    onStart: () => start(),
    onStop: (seconds: number | null, at = performance.now()) => {
      const settled = seconds ?? handTime(startRef.current, at, performance.now()) / 1000;
      stopWith(settled);
      return settled;
    },
    onAdvance: next,
  };
  // No setup: the case on a virtual cube, moved by the smart cube's turns.
  const virtual = useNoScrambleTrainer({ ...cubeFlow, active: noScramble, onAbort: abort });
  // With setup: the setup guided on the cube itself.
  const guided = useSmartSetupPractice({ ...cubeFlow, scramble: setup, active: smartSetup });
  const cube = noScramble ? virtual : guided;
  useEffect(() => { startBlockedRef.current = cubeDriven && !cube.connected; });
  // For the test cube: the setup still to make and the case's solution, in one tap.
  useOfferTestCubeMoves(!current ? [] : [
    ...(smartSetup && guided.view ? [{
      kind: 'setup' as const, alg: remainingGuide(guided.view.plan.tokens, guided.view), ...guideTurns(guided.view.plan, guided.view.progress),
    }] : []),
    ...(cubeDriven ? [{ kind: 'solution' as const, alg: current.setup.solution, grip: holdingFrame(cubeHolding) }] : []),
  ], { until: practice === 'oll' ? 'oll' : 'pll', frame: holdingFrame(cubeHolding), cross: FACE_COLOUR[holdingFrame(cubeHolding).D] });

  // Leaving the app abandons the attempt (a cube-driven solve is recorded on its own otherwise).
  useNativeTimer(state === 'running', noScramble ? virtual.reset : abort);

  // Without a cube: hold to start, let go to go, press to stop; Space too.
  // Without a setup to make first, Space on the result holds for the next case at once.
  const hold = useHoldTimer({
    active: !cubeDriven && mounted && !noneSelected && !complete,
    state, pressOnNext: !inverse, onStart: start, onStop: stop, onAbort: abort, onNext: next,
  });
  const linkUp = useCubeLinkUp();
  // With a cube, Space goes on from the result; while timing, the cube stops
  // the solve, and Space only while its link is down or gone (pressStops).
  const onSpace = useCallback((at: number) => {
    if (state === 'idle') {
      if (!noneSelected && !startBlockedRef.current) start(at);
    } else if (state === 'running') {
      if (pressStops('cube', linkUp)) cube.stopByHand(at);
    }
    else cube.next();
  }, [state, start, noneSelected, cube, linkUp]);
  useSpacebar(onSpace, cubeDriven && !complete);

  const showingResult = state === 'stopped' && !!latest;
  const position = round.position(showingResult);

  return (
    <PracticeScreens
      practice={practice}
      scope={single ? 'case' : 'random'}
      flavor={mode}
      state={state}
      hold={hold}
      elapsed={elapsed}
      setup={inverse ? setup : null}
      caseSetup={current ? current.setup.scramble : null}
      virtual={virtual.view}
      guided={guided.view}
      results={results}
      caseStats={caseTimes && caseTimes.count > 0
        ? t('detail.caseStats', { best: formatSeconds(caseTimes.best), ao5: formatSeconds(caseTimes.ao5), solves: tn('common.solves', caseTimes.count) })
        : undefined}
      progress={position && t('practice.round.progress', position)}
      some={selected.size < ids.length}
      recognition={recognitionOn}
      empty={noneSelected && (ofLabel ? <EmptyLabel practice={practice} /> : (
        <div className="flex flex-col items-center gap-2 text-center text-zinc-500 dark:text-zinc-400">
          <div className="text-sm font-medium uppercase tracking-wider">{t('trainer.noneSelected')}</div>
          <div className="text-xs">{t(practice === 'oll' ? 'trainer.oll.tickOne' : 'trainer.pll.tickOne')}</div>
        </div>
      ))}
      roundDone={complete && round.round
        ? { total: round.round.order.length, results: round.results, listHref: `/${practice}`, onRestart: round.restart }
        : null}
      onNext={cubeDriven ? cube.next : next}
      onRetry={retry}
      onStopByHand={cube.stopByHand}
      onReset={virtual.reset}
      describeCase={() => current && {
        id: current.id, draw: current.draw, auf: { align: current.settings.alignAuf ?? false, random: current.settings.randomAuf },
        effectiveAuf: current.setup.effectiveAuf, scramble: current.setup.scramble, solution: current.setup.solution,
      }}
    />
  );
}
