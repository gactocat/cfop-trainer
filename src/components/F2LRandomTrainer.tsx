'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useF2LRandomSelection } from '@/hooks/useF2LRandomSelection';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { handTime } from '@/lib/hold-timer';
import { useMounted } from '@/hooks/useMounted';
import { useF2LSlot, usePracticeHolding, usePracticeSettings } from '@/hooks/usePracticeSettings';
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
import { usePracticeSetup } from '@/hooks/usePracticeSetup';
import { useT } from '@/hooks/useT';
import { combineAuf, invertAuf, prefixAuf, splitF2LAuf } from '@/lib/f2l-auf';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import { algorithmInPlace } from '@/lib/f2l-slot';
import { aufStartOf } from '@/lib/auf-start';
import { movesPerSecond, solutionMoves } from '@/lib/move-count';
import { saveCubeSolve, type CaseTimes, type PracticeCase, type PracticeTimes, type TimeScope, type UsedAlgorithm } from '@/lib/practice-log';
import { practiceTimes } from '@/lib/practice-times';
import { timesRecognition } from '@/lib/practice-mode';
import { pickStaleWeighted } from '@/lib/stale-weighted-pick';
import { guideTurns, remainingGuide } from '@/lib/test-cube-hints';
import { averageOfN, bestSeconds, formatSeconds } from '@/lib/stats';
import { F2L_IDS, type F2LAlgorithmRecord, type F2LId } from '@/types/f2l';
import type { Auf } from '@/types/pll';
import type { TrainerState } from '@/lib/practice-screen';
import { EmptyLabel } from './CaseLabelMarks';
import { PracticeScreens } from './PracticeScreens';
import { FACE_COLOUR, holdingFrame } from '@/lib/smart-cube/holding';
import { pressStops } from '@/lib/solve/solve-screen';

/** The case drawn, with the seed of its setup (scramble and orientation offset) and the round it was dealt from. */
interface Drawn {
  id: F2LId;
  seed: number;
  round: PracticeRound<F2LId> | null;
}

interface F2LTrainerProps {
  ids: readonly F2LId[];
  selected: ReadonlySet<F2LId>;
  /** The algorithm a case is set up and shown with; null falls back to speedcubedb's primary. */
  algorithmFor: (id: F2LId) => UsedAlgorithm | null;
  /** Where each solve's time is saved: the algorithm's times. */
  times: PracticeTimes;
  /** Case practice: one case, with the practised algorithm's figures. */
  caseTimes?: CaseTimes;
}

// Saves each solve to the times of the algorithm it was solved with.
function useF2LTimes(scope: TimeScope) {
  const { all, add, addTime } = useF2LAlgorithms();
  return useMemo(() => practiceTimes({
    scope, records: all, caseOf: (r) => r.f2lId, addTime,
    register: (caseId, used) => add({ f2lId: caseId as F2LId, auf: used.auf, algorithm: used.algorithm }),
  }), [scope, all, add, addTime]);
}

// Random F2L practice: the cases ticked in the grid, with the starred
// algorithms; each solve is saved to that algorithm's times.
export function F2LRandomTrainer() {
  const { starredFor } = useF2LAlgorithms();
  const { selected } = useF2LRandomSelection();
  const times = useF2LTimes('random');
  return <F2LTrainer ids={F2L_IDS} selected={selected} algorithmFor={starredFor} times={times} />;
}

// Practice of one algorithm from its case page: the same trainer with a
// single case, timed into that algorithm's times.
export function F2LCaseTrainer({ record }: { record: F2LAlgorithmRecord }) {
  const { id, f2lId, auf, algorithm, times } = record;
  const ids = useMemo(() => [f2lId], [f2lId]);
  const selected = useMemo(() => new Set([f2lId]), [f2lId]);
  const algorithmFor = useCallback(() => ({ id, auf, algorithm }), [id, auf, algorithm]);
  const saveTo = useF2LTimes('case');
  const caseTimes = useMemo<CaseTimes>(() => ({
    best: bestSeconds(times),
    ao5: averageOfN(times, 5),
    count: times.length,
  }), [times]);
  return <F2LTrainer ids={ids} selected={selected} algorithmFor={algorithmFor} times={saveTo} caseTimes={caseTimes} />;
}

export function F2LTrainer({ ids, selected, algorithmFor, times, caseTimes }: F2LTrainerProps) {
  const { t, tn } = useT();
  const { settings: scrambleSettings } = usePracticeSettings();
  // Where the case's pair goes on the cube as it is held (its colours turn the holding, usePracticeHolding).
  const slotPlace = useF2LSlot().slot.place;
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
  const inverse = mode === 'inverse' || smartSetup;
  // The case with the seed for its setup, drawn together so the setup is
  // stable across re-renders but different on every draw.
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const current = drawn?.id ?? null;
  const setupSeed = drawn?.seed ?? 0;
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

  // Draw from the selected cases (all of `ids` if none, which cannot start),
  // with a fresh seed for the case's setup; null once a round is done.
  const pickRandom = useCallback((): Drawn | null => {
    const id = round.round
      ? round.nextCase
      : pickStaleWeighted(pool.length > 0 ? pool : ids, (id) => lastSolved.get(id), Date.now());
    return id === null ? null : { id, seed: Math.floor(Math.random() * 0x7fffffff), round: round.round };
  }, [round.round, round.nextCase, pool, ids, lastSolved]);

  const noneSelected = mounted && selected.size === 0;
  const ofLabel = useCaseLabels('f2l').chosen !== null;
  // Recognition timed apart from the solve: chosen, and on a smart cube
  // (kept through an attempt with the flavor, so a cube lost mid-attempt
  // still times that one).
  // Case practice has nothing to recognise, so it never times it.
  const recognitionOn = mounted && !single && timesRecognition(mode, scrambleSettings.measureRecognition === true);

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

  // The case screen shows the case (its setup, or the case itself on the
  // cube), so a case is drawn as soon as the trainer is idle without one
  // (first client render, after each solve, or when the mode is switched). This is
  // the "adjust state during render" pattern: React re-renders immediately with
  // the new state. Gated on `mounted` so the server markup stays deterministic.
  // A round switched on or dealt again redraws the case from it.
  if (mounted && state === 'idle' && !noneSelected && !complete &&
      (drawn === null || drawn.round !== round.round || !selected.has(drawn.id))) {
    setDrawn(pickRandom());
  }

  /** `at`: when the timer was let go; now for a start by the cube. */
  const start = useCallback((at = performance.now()) => {
    if (!mounted || noneSelected || complete) return;
    // The case already shown is timed (one is drawn now only if none is).
    if (!current) {
      const next = pickRandom();
      if (!next) return;
      setDrawn(next);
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

  // On to the next case.
  const next = useCallback(() => {
    setState('idle');
    setElapsed(0);
    setDrawn(null);
  }, []);

  // The same case again: the case drawn stays for the next start.
  const retry = useCallback(() => {
    setState('idle');
    setElapsed(0);
  }, []);

  // Abandon the attempt but keep the case (a reset while timing, Escape, leaving the app).
  const abort = useCallback(() => {
    setState('idle');
    setElapsed(0);
  }, []);

  // Everything the three case screens need, derived once from the drawn case
  // and its seed. The given algorithm (the starred one in random practice)
  // wins; the speedcubedb primary, whose leading U turn is its AUF, is the
  // fallback.
  const shown = useMemo(() => {
    if (!current) return null;
    const def = getF2LDefinition(current);
    const star = algorithmFor(current);
    const primary = splitF2LAuf(def?.primaryAlg ?? '');
    const auf: Auf = star?.auf ?? primary.auf;
    const written = star?.algorithm ?? primary.rest;
    const made = buildF2LSetup(current, { auf, body: written }, aufStartOf(scrambleSettings), seededRandom(setupSeed));
    // The slot's place (f2l-slot.ts): the case is set up there and the
    // algorithm shown for it, both conjugated by the same y (U turns, and so
    // the AUF, stay as they are).
    const setup = { ...made, scramble: algorithmInPlace(made.scramble, slotPlace) };
    const body = algorithmInPlace(written, slotPlace);
    // The U turn needed from the shown orientation before the body.
    const effectiveAuf = combineAuf(invertAuf(setup.uOffset), auf);
    // The algorithm its time is saved to: the given one, or the primary as a preset.
    const used: UsedAlgorithm = { id: star?.id, auf, algorithm: written };
    return { def, auf, body, setup, effectiveAuf, used };
  }, [current, algorithmFor, scrambleSettings, setupSeed, slotPlace]);
  // The setup to make, as face turns worked out from the case's state (varied
  // in random practice); the plain setup only fixes that state.
  const setup = usePracticeSetup(inverse && shown
    ? { kind: 'f2l', plain: shown.setup.scramble, noise: !single, draw: setupSeed }
    : null);
  const nameOf = (id: F2LId) => {
    const def = getF2LDefinition(id);
    return def ? t('common.f2lCase', { number: def.number }) : id;
  };

  // Without a cube: stopping records the solve in the session and the
  // algorithm's times at once.
  const stop = useCallback((at: number) => {
    const seconds = handTime(startRef.current, at, performance.now()) / 1000;
    stopWith(seconds);
    if (!current || !shown || seconds <= 0) return;
    const moveCount = shown.body ? solutionMoves(shown.effectiveAuf, shown.body) : null;
    const saved = times.add(current, shown.used, seconds);
    log.add({
      caseId: current,
      name: shown.def ? t('common.f2lCase', { number: shown.def.number }) : current,
      solution: shown.body ? prefixAuf(shown.effectiveAuf, shown.body) : '',
      seconds,
      recognitionMs: null,
      moveCount,
      tps: moveCount === null ? null : movesPerSecond(moveCount, seconds),
      pb: saved?.pb ?? false,
    });
  }, [current, shown, times, log, t, stopWith]);

  // With a smart cube, either flow runs from the cube: solves are recorded in
  // this session's log as they stop, and the next case follows on Next.
  const cubeHolding = usePracticeHolding('f2l');
  const cubeFlow = {
    practice: 'f2l' as const,
    scramble: shown ? shown.setup.scramble : null,
    trainerState: state,
    recognition: recognitionOn,
    log,
    describe: () => shown && current && {
      caseId: current,
      name: nameOf(current),
      solution: shown.body ? prefixAuf(shown.effectiveAuf, shown.body) : '',
    },
    // Each solve also saves its time to the algorithm, with the cube's record of it.
    record: (info: PracticeCase, seconds: number, solve: SmartSolve | null) => saveCubeSolve({
      times, caseId: info.caseId, used: shown?.used ?? null, seconds, solve,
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
  // Leaving the app abandons the attempt (a cube-driven solve is recorded on its own otherwise).
  useNativeTimer(state === 'running', noScramble ? virtual.reset : abort);
  useEffect(() => { startBlockedRef.current = cubeDriven && !cube.connected; });
  // For the test cube: the setup still to make and the case's solution, in one tap.
  useOfferTestCubeMoves(!shown ? [] : [
    ...(smartSetup && guided.view ? [{
      kind: 'setup' as const, alg: remainingGuide(guided.view.plan.tokens, guided.view), ...guideTurns(guided.view.plan, guided.view.progress),
    }] : []),
    ...(cubeDriven && shown.body ? [{ kind: 'solution' as const, alg: prefixAuf(shown.effectiveAuf, shown.body), grip: holdingFrame(cubeHolding) }] : []),
  ], { until: 'f2l', frame: holdingFrame(cubeHolding), cross: FACE_COLOUR[holdingFrame(cubeHolding).D] });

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
      practice="f2l"
      scope={single ? 'case' : 'random'}
      flavor={mode}
      state={state}
      hold={hold}
      elapsed={elapsed}
      setup={inverse ? setup : null}
      caseSetup={shown ? shown.setup.scramble : null}
      virtual={virtual.view}
      guided={guided.view}
      results={results}
      caseStats={caseTimes && caseTimes.count > 0
        ? t('detail.caseStats', { best: formatSeconds(caseTimes.best), ao5: formatSeconds(caseTimes.ao5), solves: tn('common.solves', caseTimes.count) })
        : undefined}
      progress={position && t('practice.round.progress', position)}
      some={selected.size < ids.length}
      recognition={recognitionOn}
      empty={noneSelected && (ofLabel ? <EmptyLabel practice="f2l" /> : (
        <div className="flex flex-col items-center gap-2 text-center text-zinc-500 dark:text-zinc-400">
          <div className="text-sm font-medium uppercase tracking-wider">{t('trainer.noneSelected')}</div>
          <div className="text-xs">{t('trainer.f2l.tickOne')}</div>
        </div>
      ))}
      roundDone={complete && round.round
        ? { total: round.round.order.length, results: round.results, listHref: '/f2l', onRestart: round.restart }
        : null}
      onNext={cubeDriven ? cube.next : next}
      onRetry={retry}
      onStopByHand={cube.stopByHand}
      onReset={virtual.reset}
      describeCase={() => current && shown && {
        id: current, seed: setupSeed, auf: shown.auf, effectiveAuf: shown.effectiveAuf, uOffset: shown.setup.uOffset,
        scramble: shown.setup.scramble, body: shown.body, slotPlace, holding: cubeHolding,
      }}
    />
  );
}
