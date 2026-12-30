'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useCubeSolve } from '@/hooks/useCubeSolve';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { handTime, pressMoment } from '@/lib/hold-timer';
import { onlyStops } from '@/lib/stop-press';
import { useMounted } from '@/hooks/useMounted';
import { useWarmCube } from '@/hooks/useWarmCube';
import { useKeepAwake, useNativeTimer } from '@/hooks/useNativeTimer';
import { useSampleData } from '@/hooks/usePastSolves';
import { useModeScrambleSpec, useScramble } from '@/hooks/useScramble';
import { useCubeLinkUp, useSmartCube } from '@/hooks/useSmartCube';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useSolves } from '@/hooks/useSolves';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useT } from '@/hooks/useT';
import { useLapMs, useTimerSample } from '@/hooks/useTimerSample';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import { usePbHaptic, useSolvePersonalBest } from '@/hooks/usePersonalBest';
import { useReviewRequest } from '@/hooks/useReviewRequest';
import { invertAlg } from '@/lib/invert-alg';
import { FACE_COLOUR } from '@/lib/smart-cube/holding';
import { saveSolve } from '@/lib/solve-store';
import { inspectionPenalty } from '@/lib/solve/inspection';
import { track } from '@/lib/analytics';
import { cubeKind } from '@/lib/smart-cube-store';
import { modeHandSolve, modeRecordStages } from '@/lib/solve/mode-record';
import { scrambleState } from '@/lib/solve/scramble';
import { scrambleFeed } from '@/lib/solve/scramble-client';
import { DEFAULT_MODE_CROSS, SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { pressStops, solveScreenOf, timerFaceOf } from '@/lib/solve/solve-screen';
import type { Penalty, SolveRecord } from '@/lib/solve/solve-record';
import { hasSolves } from '@/lib/solve/solve-library';
import { remainingGuide } from '@/lib/test-cube-hints';
import { setTimerFocus } from '@/lib/timer-focus';
import { useScreenHidden } from './KeptScreen';
import { RecordLead, SolveNeighbours } from './SolveRecords';
import { SolveRecordsButton } from './SolveRecordsButton';
import { cubeSolveStatus, DnfButton, ScrambleHead, ScrambleMoves, SolveFrame, SolveResult, TimerHead } from './SolveScreens';
import { PenaltyButtons } from './SolvePenalty';
import { ShareButton } from './SolveShare';
import { SolveScale } from './SolveScale';
import { SolveSettingsButton } from './SolveSettings';
import { CubeConnection, NewScrambleButton, SolveToolbar } from './SolveToolbar';
import { InfoTip } from './InfoTip';
import { buttonClass, iconButtonClass, KeyHint, Loader, LoaderArea, NextIcon, primaryIconButtonClass } from './ui';
import { StripPortal, useSideStrip } from './SideStrip';
import { TimerSample, TimerSampleSwitch } from './TimerSamples';
import { VirtualCube } from './VirtualCube';

// A solve from a random-state scramble, of any kind (solve-modes.ts): a
// whole CFOP solve, or the cross, F2L or the last layer on its own, whose
// scramble leaves the parts before it solved and whose solve ends when its
// part is done. The same three screens in turn for each:
//
// - Scramble: the scramble (in its panel, as on the result), a 3D cube (the scrambled cube in the scramble
//   orientation; with a smart cube, the cube as it is, turning the next move
//   part of the way), the smart cube and the new scramble and settings
//   buttons. The records are a page under it, from an icon in the header;
//   this screen stays as it is behind them (KeptScreen).
// - Timer: with a smart cube, it comes by itself once the cube is scrambled:
//   the inspection counts up (when on) until the first turn starts the
//   timer, and the cube reaching the mode's goal stops it (solved, a cross
//   of any colour, the first two layers), with a quiet DNF. With a cube or
//   without, the digits take the scramble's place (the scramble, a hint
//   once the solve is under way, is not shown from the inspection on) and
//   the 3D cube stays as it was on the scramble screen (same size, same
//   place). Without one, a press held on the scramble screen brings it up: red
//   0.00, green once letting go starts, then the timer runs until a press
//   anywhere (or Space). With inspection on, a tap starts the inspection
//   first and the press is held from there. Starting after the inspection's
//   15 s (or 45 s, as set) adds +2, 2 s more DNF.
// - Result: the solve as its page in the records shows it (SolveResult):
//   its star, date and timing at the top left (RecordLead), the scramble, the cube through the solve, the time, its moves, TPS,
//   inspection and cross colour (not for the last layer, whose cross was
//   there before), Try again beside the scramble (the same scramble) and
//   Next under the figures, Share at the top right as on the solve's page
//   (the result as an image, SolveShare), then with a cube the
//   mode's stages, each taking the cube to where it began, the cube kept in
//   view above them. +2 and DNF under the time, here alone and only for a
//   solve timed by hand: a smart cube's timing needs neither.
//   A solve's page in the records has the same Try again, which brings this
//   screen back to the scramble screen with that solve's scramble.
//
// Each kind keeps its own settings and records (its `event`). Solves are
// kept on the device, or in the account when signed in, as soon as they
// stop.
/** Where the developer cube's CFOP solve stops for each goal. */
const SOLVE_UNTIL = { solved: 'solved', cross: 'cross', f2l: 'f2l' } as const;

/**
 * On a large window, the room at the top of a solve's scramble and timer
 * screens (--solve-room, globals.css): the scramble's panel and the status
 * line under it, or the timer's digits with their name and the line under
 * them; and the line at the foot (--solve-tail), as tall as the DNF button
 * that comes in it. Both less than a practice's, whose controls have a row
 * of their own and whose foot holds the recognition's figure, so a solve
 * grows a little more.
 */
const SOLVE_ROOM = 'large:[--solve-room:11.25rem] large:[--solve-tail:2.25rem]';

export function ModeSolve({ mode }: { mode: SolveMode }) {
  // Its screens take the solve's sizes on a tall wide window.
  return <SolveScale value><ModeSolveScreens mode={mode} /></SolveScale>;
}

function ModeSolveScreens({ mode }: { mode: SolveMode }) {
  const { t } = useT();
  const mounted = useMounted();
  // Behind its records or one solve of them (see KeptScreen).
  const hidden = useScreenHidden();
  // The scramble and timer screens' 3D cube: its code loads while the scramble is made.
  useWarmCube(!hidden);
  const settings = useSolveSettings(mode);
  const sample = useTimerSample();
  const inspectionOn = mounted && settings.inspection;
  const inspectionSeconds = settings.inspectionSeconds;
  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const linkUp = useCubeLinkUp();
  // F2L and the last layer: the scramble leaves a white cross where the scramble orientation puts it.
  const cross = DEFAULT_MODE_CROSS;
  const spec = useModeScrambleSpec(mode);
  const { scramble, failed, given, next, spend, reuse } = useScramble(spec);
  const solves = useSolves(mode);
  // Developer mode's sample fills Full Solve's records, so they open without a solve of the viewer's own.
  const sampled = useSampleData() !== null && mode === 'cfop';
  const lapMs = useLapMs(solves.solves);
  // The inspection before a solve without the cube (performance.now() it began).
  const [inspecting, setInspecting] = useState<number | null>(null);
  // The attempt being timed, by the on-screen timer or by the cube.
  const [timer, setTimer] = useState<{
    by: 'hand' | 'cube';
    since: number;
    scramble: string;
    penalty?: Penalty;
    inspectionMs?: number;
  } | null>(null);
  // The solve on the result screen, as saved (penalties set later show from the store).
  const [latest, setLatest] = useState<SolveRecord | null>(null);
  // Once saved it shows from the store (penalties set later); deleted from
  // its page under this one, it is gone from the result too.
  const stored = latest === null ? undefined : solves.solves.find((s) => s.id === latest.id);
  const [seen, setSeen] = useState<string | null>(null);
  if (stored && seen !== stored.id) setSeen(stored.id);
  const solved = latest === null || (!stored && seen === latest.id) ? null : stored ?? latest;
  // The sample's timer keeps the last solve: one timed by hand goes on at once, with no result screen; a cube's once its result is left.
  const goesOn = sample !== 'today';
  const [left, setLeft] = useState<string | null>(null);
  const last = goesOn && solved && (solved.timer === 'hand' || left === solved.id) ? solved : null;
  const result = last ? null : solved;
  // A personal best of its kind (single, ao5, ao12), with a success tap in the app once it shows.
  const pb = useSolvePersonalBest(mode, solved && latest);
  usePbHaptic(solved?.id ?? null, pb !== null);
  // In the iOS app, a PB may ask for an App Store review (lib/review-store.ts).
  useReviewRequest(solved?.id ?? null, pb !== null, solved?.penalty === 'dnf');
  // A scramble given from a solve's page (Try again): its solve begins
  // again from the scramble screen, whatever this screen was showing.
  const [givenSeen, setGivenSeen] = useState(given);
  if (givenSeen !== given) {
    setGivenSeen(given);
    if (goesOn) setLeft(solved?.id ?? null);
    else setLatest(null);
    setTimer(null);
    setInspecting(null);
  }

  // When the last solve stopped: the Space that stopped it must not also go on to the next.
  const stoppedAt = useRef(-Infinity);
  const record = useCallback((solve: SolveRecord) => {
    stoppedAt.current = performance.now();
    // Shown at once; kept for this visit only when it cannot be stored.
    saveSolve(solve).catch(() => {});
    // Solved: the screen opened again later shows a new scramble.
    spend(solve.scramble);
    track('solve_completed', {
      mode, smart_cube: solve.timer === 'cube', penalty: solve.penalty ?? 'none', stages: (modeRecordStages(solve)?.length ?? 0) > 0,
      ...cubeKind(solve.timer === 'cube'),
    });
    setLatest(solve);
    setTimer(null);
    setInspecting(null);
    if (goesOn && solve.timer === 'hand') next();
  }, [mode, spend, goesOn, next]);

  // The inspection's outcome when the solve starts: its length and any penalty.
  const fromInspection = (ms: number | null) => (ms === null || !inspectionOn ? {} : {
    inspectionMs: ms,
    ...(inspectionPenalty(ms, inspectionSeconds) ? { penalty: inspectionPenalty(ms, inspectionSeconds)! } : {}),
  });
  const begin = (by: 'hand' | 'cube', since: number, inspectionMs: number | null) => {
    if (!scramble) return;
    setInspecting(null);
    setTimer({ by, since, scramble, ...fromInspection(inspectionMs) });
    track('solve_started', { mode, smart_cube: by === 'cube', ...cubeKind(by === 'cube') });
  };
  // Stopped on screen, by the press made at `at`: a cube solve stopped this way is timed on screen too.
  const stopByHand = (at: number, penalty?: Penalty) => {
    if (timer) record(modeHandSolve(mode, timer.scramble, handTime(timer.since, at, performance.now()), { penalty: penalty ?? timer.penalty, inspectionMs: timer.inspectionMs }));
  };

  // With a smart cube: guided scramble, then the cube starts and stops.
  // Off on the result screen, so turning the cube there starts nothing.
  const byCube = connected && result === null && timer?.by !== 'hand' && inspecting === null && !hidden;
  const cubeSolve = useCubeSolve({
    mode,
    cross,
    active: byCube,
    scramble,
    holding: settings,
    onStart: (inspectionMs) => begin('cube', performance.now(), inspectionMs),
    onStop: (solve) => record({ ...solve, ...(timer?.penalty ? { penalty: timer.penalty } : {}), ...(timer?.inspectionMs !== undefined ? { inspectionMs: Math.round(timer.inspectionMs) } : {}) }),
  });
  const screen = cubeSolve.screen;
  const cubeReady = byCube && screen?.phase === 'ready';
  const cubeInspectionSince = cubeReady && inspectionOn ? screen!.readySince : null;
  // A solve the cube is timing stops only when the cube is done (or on DNF):
  // a tap, click or Space does not end it. Once the cube cannot stop it (its
  // link down or gone mid-solve), a press does, so the solve can always be ended.
  const cubeRunning = timer?.by === 'cube';
  const cubeTiming = byCube && linkUp && screen?.phase === 'running';
  const pressStopsCube = cubeRunning && pressStops('cube', cubeTiming);
  // For the test cube: the scramble still to make, and the way back to solved;
  // its CFOP solve stops at this kind's goal, turned over from this scramble orientation.
  useOfferTestCubeMoves(!byCube || !scramble ? [] : [
    { kind: 'scramble', alg: screen?.phase === 'scramble' ? remainingGuide(screen.tokens, screen) : '', grip: settings.frame },
    { kind: 'unscramble', alg: invertAlg(scramble), grip: settings.frame },
  ], { until: SOLVE_UNTIL[SOLVE_MODE[mode].goal], frame: settings.frame, cross: FACE_COLOUR[settings.frame.U] });
  // A DNF from the timer screen: the solve stops (before the first turn, with no time).
  const dnf = (at: number) => {
    if (timer) stopByHand(at, 'dnf');
    else if (scramble) {
      const since = cubeInspectionSince ?? inspecting;
      record(modeHandSolve(mode, scramble, 0, { penalty: 'dnf', ...(since !== null ? { inspectionMs: handTime(since, at, performance.now()) } : {}) }));
    }
  };

  // Without one: a tap starts the inspection (when on); then hold, let go, press to stop.
  const tapToInspect = mounted && !byCube && inspectionOn && result === null && inspecting === null && timer === null && scramble !== null;
  const startInspection = useCallback((at: number) => {
    // With no result between them, the press that stopped a solve (its Space, the other fingers of a slap) must not begin the next.
    if (at - stoppedAt.current > 300) setInspecting(at);
  }, []);
  const hold = useHoldTimer({
    active: mounted && scramble !== null && !byCube && !cubeRunning && result === null && !tapToInspect,
    state: timer?.by === 'hand' ? 'running' : 'idle',
    pressOnNext: false,
    // The inspection ends and the solve begins at one moment, the release.
    onStart: (at) => begin('hand', at, inspecting === null ? null : Math.max(0, at - inspecting)),
    onStop: (at) => stopByHand(at),
    onAbort: () => setTimer(null),
    onNext: () => {},
  });
  useSpacebar(startInspection, tapToInspect);

  const flow = {
    result: result !== null,
    timing: timer !== null,
    inspectionSince: inspecting ?? cubeInspectionSince,
    hold: byCube ? 'idle' as const : hold.phase,
    cubeReady,
  };
  const on = solveScreenOf(flow);

  // The timer screen has the page to itself but the header's back and
  // title: the rest steps aside (after the hold timer's own effect, so this one has the last word).
  useEffect(() => { setTimerFocus(on === 'timer' && !hidden); }, [on, hold.phase, hidden]);
  useEffect(() => () => setTimerFocus(false), []);

  const abortCube = () => {
    setTimer(null);
    cubeSolve.restart();
  };
  // Stable handlers for the key and app listeners, reading this render's state.
  const latestHandlers = useRef({ stopByHand, abortCube, abandon: () => {} });
  useEffect(() => {
    latestHandlers.current = {
      stopByHand,
      abortCube,
      abandon: cubeRunning ? abortCube : () => { setTimer(null); setInspecting(null); },
    };
  });
  const onSpaceStop = useCallback((at: number) => latestHandlers.current.stopByHand(at), []);
  const onEscapeCube = useCallback(() => latestHandlers.current.abortCube(), []);
  const onLeave = useCallback(() => latestHandlers.current.abandon(), []);
  const cancelInspection = useCallback(() => setInspecting(null), []);
  // Space stops a cube solve by hand only once the cube cannot (see
  // pressStopsCube); Escape abandons it, or the inspection.
  useSpacebar(onSpaceStop, pressStopsCube);
  useEscapeKey(onEscapeCube, cubeRunning);
  useEscapeKey(cancelInspection, inspecting !== null && hold.phase === 'idle' && timer === null);
  // Leaving the iOS app abandons the attempt; a connected cube keeps the screen on.
  useNativeTimer(timer !== null || inspecting !== null, onLeave);
  useKeepAwake(connected);

  // Result: Try again keeps the scramble, Next (or Space) brings a new one.
  const retry = useCallback(() => {
    track('try_again', { mode, from: 'result' });
    reuse();
    if (goesOn) setLeft(latest?.id ?? null);
    else setLatest(null);
  }, [mode, reuse, goesOn, latest]);
  const goNext = useCallback(() => {
    if (goesOn) setLeft(latest?.id ?? null);
    else setLatest(null);
    next();
  }, [next, goesOn, latest]);
  // The result shows within the keydown that stopped the timer, so its Space
  // listener would see that same press; it waits for the next one (by when
  // the key went down: a result slow to draw makes the same press look late).
  const nextBySpace = useCallback((pressedAt: number) => {
    if (pressedAt - stoppedAt.current > 300) goNext();
  }, [goNext]);
  useSpacebar(nextBySpace, on === 'result');

  // One 3D cube for the scramble and timer screens: the scrambled cube
  // without a smart cube; with one, the cube as it is, turning the next
  // move of the guide while scrambling.
  const scrambled = useMemo(() => (scramble ? scrambleState(scramble, settings.frame) : null), [scramble, settings.frame]);
  const guide = byCube && cube.state
    ? { state: cube.state, move: on === 'scramble' && screen ? screen.nextMove : { frame: settings.frame, alg: '' } }
    : scrambled && { state: scrambled, move: { frame: settings.frame, alg: '' } };
  const cubeView = mounted && guide && (
    <VirtualCube practice={null} holding={null} guide={guide} still className="h-full w-full" />
  );

  const rerouted = byCube && screen?.routeKind === 'reroute';
  const tokens = rerouted ? screen!.tokens : scramble?.split(' ') ?? [];
  const done = !byCube || !screen ? null : screen.phase === 'ready' ? tokens.length : screen.routeKind === null ? null : screen.doneTokens;

  const status = byCube && scramble ? cubeSolveStatus(screen, cube.state !== null) : null;

  // The import offer is in the records: they open for it too, without a solve in the account.
  const records = !hidden && <SolveRecordsButton mode={mode} show={sampled || solves.offer > 0 || hasSolves(solves)} action={<TimerSampleSwitch />} />;
  const strip = useSideStrip();

  if (on === 'result' && result) {
    const nextLabel = t('trainer.noScramble.next');
    return (
      <>
        {records}
        {/* iPhone Duo's side strip: Next, the result's primary button, at its foot. */}
        {strip && (
          <StripPortal primary>
            <button type="button" onClick={goNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
          </StripPortal>
        )}
        <SolveResult
          record={result}
          label={t('solve.result.title')}
          cube={cubeView}
          lead={<RecordLead record={result} />}
          nav={<SolveNeighbours mode={mode} id={result.id} solves={solves.solves} />}
          // At the top right as on the solve's page: Share acts on the solve, not on the scramble or Next.
          corner={<ShareButton record={result} from="result" pb={pb} />}
          history={solves.status === 'loading' ? undefined : solves.solves}
          arrive
          penalty={result.timer === 'hand' && <PenaltyButtons record={result} />}
          scrambleAction={(
            <button data-ui="SolveResult.tryAgain" type="button" onClick={retry} className={buttonClass('secondary')}>{t('solve.tryAgain')}</button>
          )}
          actions={!strip && (
            <button type="button" onClick={goNext} className={buttonClass('primary')}>
              {t('trainer.noScramble.next')}
              <KeyHint>Space</KeyHint>
            </button>
          )}
        />
      </>
    );
  }

  // The samples of this branch: one screen from the scramble to the stop.
  if (sample !== 'today' && mounted) {
    const withCube = byCube || cubeRunning;
    const since = flow.inspectionSince;
    const label = timer !== null && (!withCube || pressStopsCube) ? t('trainer.tapToStopAria')
      : withCube ? t(on === 'timer' ? 'solve.cube.timerAria' : rerouted ? 'solve.cube.routeTitle' : 'solve.scramble')
        : since !== null ? t('solve.inspection.aria') : on === 'timer' ? t('trainer.hold.aria') : t('solve.scramble');
    return (
      <>
        {records}
        <TimerSample
          look={sample}
          by={withCube ? 'cube' : 'hand'}
          status={status === 'solve.cube.syncing' || status === 'solve.cube.routing' ? <Loader label={t(status)} /> : status && t(status)}
          onStop={pressStopsCube ? (event) => { onlyStops(event.nativeEvent); stopByHand(pressMoment(event.nativeEvent)); } : undefined}
          shownMs={timer?.by === 'cube' ? cubeSolve.shownElapsed : undefined}
          label={label}
          ready={withCube ? cubeReady : scramble !== null}
          inspectionOn={inspectionOn}
          inspectionSince={since}
          inspectionSeconds={inspectionSeconds}
          timingSince={timer?.since ?? null}
          hold={flow.hold}
          // While it runs, the hold timer stops it on a press anywhere.
          onPress={withCube || !scramble || timer !== null ? undefined
            : tapToInspect ? (event) => { if (!event.isPrimary) return; event.preventDefault(); startInspection(pressMoment(event.nativeEvent)); }
              : hold.pressProps.onPointerDown}
          scramble={scramble ? <ScrambleMoves tokens={tokens} done={done} undo={byCube && screen?.phase === 'scramble' ? screen.undo : ''} />
            : failed ? <p className="text-center text-read text-secondary">{t('solve.scramble.failed')}</p>
              : <LoaderArea loader="size-6 text-[#43bd89]" label={t('solve.scramble.making')} />}
          tools={[
            // With a cube elsewhere the moves are the turns to its scramble: the (i) says so.
            <><NewScrambleButton onPress={next} disabled={!scramble} />{rerouted && scramble && <InfoTip help="solve.reroute" params={{ scramble }} />}</>,
            <><CubeConnection /><SolveSettingsButton settings={settings} disabled={false} className={iconButtonClass()} /></>,
          ]}
          cube={cubeView}
          last={last}
          lapMs={lapMs}
          history={solves.status === 'loading' ? undefined : solves.solves}
          actions={withCube && on === 'timer' ? <DnfButton onDnf={dnf} /> : last && (
            <>
              {last.timer === 'hand' && <PenaltyButtons record={last} />}
              <button data-ui="TimerSample.tryAgain" type="button" className={buttonClass('secondary')}
                onClick={() => { track('try_again', { mode, from: 'result' }); scrambleFeed(spec).give(last.scramble); }}>{t('solve.tryAgain')}</button>
              <ShareButton record={last} from="result" pb={pb} />
            </>
          )}
        />
      </>
    );
  }

  if (on === 'timer') {
    const face = timerFaceOf({ inspectionSince: flow.inspectionSince, hold: flow.hold, timingSince: timer?.since ?? null });
    const withCube = byCube || cubeRunning;
    // With a cube, the cube stops the solve (a press only once it cannot,
    // see pressStopsCube). Without one, the press held starts it (the hold
    // timer listens on the window once held, and stops the solve on any
    // press while it runs).
    const press = withCube ? (pressStopsCube ? (event: ReactPointerEvent) => { onlyStops(event.nativeEvent); stopByHand(pressMoment(event.nativeEvent)); } : undefined)
      : timer === null ? hold.pressProps.onPointerDown : undefined;
    const label = timer !== null && (!withCube || pressStopsCube) ? t('trainer.tapToStopAria')
      : withCube ? t('solve.cube.timerAria')
        : inspecting !== null ? t('solve.inspection.aria') : t('trainer.hold.aria');
    return (
      <>
        {records}
        <SolveFrame
          label={label}
          onPress={press}
          pressNear={!withCube && 'parts'}
          cube={cubeView}
          cubeSize="large"
          className={SOLVE_ROOM}
          head={<TimerHead face={face} inspectionSince={flow.inspectionSince} inspectionSeconds={inspectionSeconds}
            shown={timer?.by === 'cube' ? cubeSolve.shownElapsed : undefined} />}
          tail={withCube && <DnfButton onDnf={dnf} />}
        />
      </>
    );
  }

  // The scramble screen: without a cube, pressing the scramble or the
  // cube (not the background) starts the inspection (when on) or the press held that starts the timer.
  const press = !mounted || byCube || !scramble ? undefined
    : tapToInspect ? (event: ReactPointerEvent) => { event.preventDefault(); startInspection(pressMoment(event.nativeEvent)); }
      : hold.pressProps.onPointerDown;
  return (
    <>
      {records}
      <SolveFrame
        label={t(rerouted ? 'solve.cube.routeTitle' : 'solve.scramble')}
        onPress={press}
        pressNear="parts"
        cube={cubeView}
        cubeSize="large"
        className={SOLVE_ROOM}
        head={(
          <ScrambleHead
            action={mounted && <SolveToolbar settings={settings} onNewScramble={next} newDisabled={!scramble} />}
            scramble={scramble}
            failed={failed}
            tokens={tokens}
            done={done}
            undo={byCube && screen?.phase === 'scramble' ? screen.undo : ''}
            rerouted={rerouted}
            status={status === 'solve.cube.syncing' || status === 'solve.cube.routing' ? <Loader label={t(status)} /> : status && t(status)}
            lines={3}
            title={t('solve.scramble.section')}
          />
        )}
      />
    </>
  );
}
