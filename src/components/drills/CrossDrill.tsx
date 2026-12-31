'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useCubeSolve } from '@/hooks/useCubeSolve';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { useMounted } from '@/hooks/useMounted';
import { useKeepAwake, useNativeTimer } from '@/hooks/useNativeTimer';
import { useCaseHolding } from '@/hooks/usePracticeSettings';
import { useModeScrambleSpec, useScramble } from '@/hooks/useScramble';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import {
  byColour, coloursOf, crossSummary, doneColours, easiest, fewestByColour, readCrossTurns, shapeDone, STILL_ENDS_MS,
  type ColourSet, type CrossShape, type NeutralWay,
} from '@/lib/drills/cross-drill';
import {
  addCrossAttempt, getServerSnapshot, getSnapshot, newId, setDrillSettings, subscribe, type CrossAttempt, type CrossDrill as Drill,
} from '@/lib/drills/drill-store';
import { handTime, pressMoment, toneOf } from '@/lib/hold-timer';
import { onlyStops, pressesSettle } from '@/lib/stop-press';
import { invertAlg } from '@/lib/invert-alg';
import { selectionHaptic } from '@/lib/haptics';
import { holdingColours, oppositeColour, turnedDown, userNotation, type CubeColour } from '@/lib/smart-cube/holding';
import { getSnapshot as getCubeSnapshot, subscribeTurns } from '@/lib/smart-cube-store';
import type { StagePoint } from '@/lib/solve/mode-record';
import { scrambleState } from '@/lib/solve/scramble';
import { findStageOptimal, peekStageOptimal } from '@/lib/solve/scramble-client';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { DEFAULT_MODE_CROSS } from '@/lib/solve/solve-modes';
import { X_CROSSES } from '@/lib/solve/x-cross';
import type { StageOptimalRequest, StageSolution } from '@/lib/solver/stage-optimal';
import { applyTurn, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { remainingGuide } from '@/lib/test-cube-hints';
import { COLOUR_LABEL, CrossColourMark, CubeColourMark } from '../CubeColourMark';
import { Figure, Figures } from '../Figure';
import { rotatedSteps, useStepsPlay, type PlaySteps } from '../OptimalCross';
import { cubeSolveStatus, DigitsArea, ScrambleHead, SolveFrame, useNow } from '../SolveScreens';
import { SolveScale } from '../SolveScale';
import { CubeConnection } from '../SolveToolbar';
import { StripPortal, useSideStrip } from '../SideStrip';
import { TimerDigits, timerDigitsEm } from '../TimerDigits';
import { ResultRows, SampleTime } from '../TimerSamples';
import { buttonClass, CARD, DONE_TEXT, ERROR_TEXT, GUIDE, Icon, iconButtonClass, KeyHint, Loader, NextIcon, Panel, PlayIcon, primaryIconButtonClass, Segmented, StopIcon, Switch, NOTICE_TEXT } from '../ui';
import { VirtualCube } from '../VirtualCube';
import { ColumnChart, RowChart, type KeyItem, type Row } from './CrossDrillCharts';
import { DrillResultGuide, DrillUseGuide, GUIDED_ROOM, USE_GUIDES } from './DrillGuide';
import { drillLapMs, DrillSample, DrillSampleSwitch } from './DrillSample';
import { useDevOnly } from './F2LLookaheadDrill';

// The cross drills (developer mode only for now, docs/drills.md), one set
// of screens for both:
//
// - Cross planning: from a random-state scramble, plan the cross (or an
//   X-cross) in the inspection (15 s or no limit; the fewest moves shown
//   if asked), then solve it without looking: from the first turn (or the
//   timer started) the cube and the scramble are hidden, and so they are
//   once the inspection's time is up. On a smart cube, two seconds without
//   a turn (or a press, or Space) ends it; by hand, the timer stopped, you
//   say whether it was solved.
// - Colour neutrality: the cross of a colour given (one of one, two
//   opposite or six), or of the colour you find easiest among them. On a
//   smart cube the cross done ends it; the colour made is read from the
//   cube and set beside the colour with the fewest moves.
//
// The result sets your moves beside the fewest (all six colours' for
// colour neutrality), with both to play on a cube; ten attempts make a
// session. Kept on this device only.

/** Attempts in a session. */
const SESSION_LENGTH = 10;

export function CrossPlanDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <SolveScale value><CrossScreens drill="plan" /></SolveScale>;
}

export function ColourNeutralDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <SolveScale value><CrossScreens drill="neutral" /></SolveScale>;
}

/** The fewest moves for each colour (a cross) or for one colour (an X-cross), from the scramble worker. */
function useOptimal(start: StagePoint | null, shape: CrossShape, colour: CubeColour): StageSolution[] | null {
  const request = useMemo<StageOptimalRequest | null>(() => (!start ? null : shape === 'xcross'
    ? { stage: 'xcross', state: start.state, frame: start.frame, colour }
    : { stage: 'cross', state: start.state, frame: start.frame, colour, ends: true }), [start, shape, colour]);
  const [found, setFound] = useState<{ request: StageOptimalRequest; solutions: StageSolution[] } | null>(null);
  const known = request ? peekStageOptimal(request) : undefined;
  useEffect(() => {
    if (!request || known) return;
    let live = true;
    findStageOptimal(request).then(async (answer) => {
      // A worker of an earlier deploy reads an X-cross as a cross: worked out here instead.
      const fits = request.stage !== 'xcross' || answer.solutions.every((s) => {
        let state = request.state;
        for (const turn of s.turns) state = applyTurn(state, turn.face, turn.amount);
        return shapeDone(state, request.colour, 'xcross');
      });
      const solutions = fits ? answer.solutions : (await import('@/lib/solver/stage-optimal')).stageOptimal(request).solutions;
      if (live) setFound({ request, solutions });
    }, () => { if (live) setFound({ request, solutions: [] }); });
    return () => { live = false; };
  }, [request, known]);
  if (!request) return null;
  return known?.solutions ?? (found && found.request === request ? found.solutions : null);
}

/** True once `limitMs` has gone by since `since` (never with no limit). */
function useTimeUp(since: number | null, limitMs: number): boolean {
  const [upFor, setUpFor] = useState<number | null>(null);
  useEffect(() => {
    if (since === null || limitMs <= 0) return;
    const timer = setTimeout(() => setUpFor(since), Math.max(0, since + limitMs - performance.now()));
    return () => clearTimeout(timer);
  }, [since, limitMs]);
  return since !== null && limitMs > 0 && upFor === since;
}

interface Run { by: 'cube' | 'hand'; since: number; planMs: number | null }

interface Result {
  attempt: CrossAttempt;
  start: StagePoint;
  /** Smart cube: the moves counted, cube frame. */
  turns: { face: Face; amount: Amount }[] | null;
  /** The fewest moves to each colour's shape known. */
  fewest: Partial<Record<CubeColour, number>>;
  solutions: readonly StageSolution[];
  colours: readonly CubeColour[];
}

function CrossScreens({ drill }: { drill: Drill }) {
  const { t } = useT();
  const mounted = useMounted();
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const s = data.settings;
  const plan = drill === 'plan';
  const shape: CrossShape = plan ? s.crossShape : 'cross';
  const way: NeutralWay = plan ? 'given' : s.neutralWay;
  // The cross colour set: the bottom of F2L's cases (white unless chosen).
  const base = oppositeColour(holdingColours(useCaseHolding('f2l')).top);
  const colours = useMemo(() => (plan ? [base] : coloursOf(s.neutralSet, base)), [plan, base, s.neutralSet]);
  const [given, setGiven] = useState<CubeColour>(base);
  if (!colours.includes(given)) setGiven(colours[0]);
  const wanted = useMemo(() => (way === 'given' ? [given] : colours), [way, given, colours]);

  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const settings = useSolveSettings('cross');
  const { scramble, failed, next, spend } = useScramble(useModeScrambleSpec('cross'));
  const start = useMemo<StagePoint | null>(() => (scramble ? { state: scrambleState(scramble, settings.frame), frame: settings.frame } : null), [scramble, settings.frame]);
  const solutions = useOptimal(start, shape, wanted[0]);
  const fewest = useMemo(() => fewestByColour(solutions ?? []), [solutions]);

  // A session is of one way of drilling: another starts a new one.
  const sessionKey = plan ? `plan:${shape}` : `neutral:${s.neutralSet}:${way}`;
  const [sessionOf, setSessionOf] = useState(() => ({ id: newId(), key: sessionKey }));
  if (sessionOf.key !== sessionKey) setSessionOf({ id: newId(), key: sessionKey });
  const sessionAttempts = data.cross.filter((a) => a.session === sessionOf.id);
  const sessionDone = sessionAttempts.length >= SESSION_LENGTH;

  const [inspecting, setInspecting] = useState<number | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [report, setReport] = useState<{ planMs: number | null; execMs: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const strip = useSideStrip();
  const sample = useTimerSample();

  const record = useCallback((fields: Pick<CrossAttempt, 'by' | 'colour' | 'solved' | 'broke' | 'madeAt' | 'moves' | 'planMs' | 'execMs'>, turns: Result['turns']) => {
    if (!start || !scramble) return;
    const best = easiest(fewest, colours).count;
    const attempt: CrossAttempt = {
      id: newId(), session: sessionOf.id, at: new Date().toISOString(), drill, shape,
      ...(plan ? {} : { set: s.neutralSet, way }),
      ...fields,
      ...(fields.colour && fewest[fields.colour] !== undefined ? { fewest: fewest[fields.colour] } : {}),
      ...(!plan && best !== null ? { best } : {}),
    };
    if (!attempt.broke) {
      delete attempt.broke;
      delete attempt.madeAt;
    }
    addCrossAttempt(attempt);
    spend(scramble);
    setResult({ attempt, start, turns, fewest, solutions: solutions ?? [], colours });
    setRun(null);
    setReport(null);
    setInspecting(null);
  }, [start, scramble, fewest, colours, sessionOf.id, drill, shape, plan, s.neutralSet, way, spend, solutions]);

  // With a smart cube: the scramble guided, the first turn from it starts the attempt.
  const byCube = connected && result === null && run?.by !== 'hand' && inspecting === null && report === null;
  const finish = useRef<() => void>(() => {});
  const cubeSolve = useCubeSolve({
    mode: 'cfop',
    cross: DEFAULT_MODE_CROSS,
    active: byCube,
    scramble,
    holding: settings,
    onStart: (inspectionMs) => setRun({ by: 'cube', since: performance.now(), planMs: Math.round(inspectionMs) }),
    // Solved whole: that ends it too.
    onStop: () => finish.current(),
  });
  const screen = cubeSolve.screen;
  const cubeReady = byCube && screen?.phase === 'ready';
  const cubeRunning = run?.by === 'cube';
  useEffect(() => {
    finish.current = () => {
      const turns = cubeSolve.turns();
      if (!run || run.by !== 'cube' || turns.length === 0) return;
      const reading = readCrossTurns(turns, wanted, shape);
      record({
        by: 'cube', colour: way === 'given' ? wanted[0] : reading.colour, solved: reading.solved, broke: reading.broke,
        ...(reading.madeAt !== null ? { madeAt: reading.madeAt } : {}), moves: reading.moves, planMs: run.planMs, execMs: Math.round(reading.execMs),
      }, reading.turns);
    };
  });
  // Planning blind: two seconds still ends it. Colour neutral: the cross done does.
  useEffect(() => {
    if (!cubeRunning) return;
    let still: ReturnType<typeof setTimeout> | null = null;
    const wait = () => {
      if (still) clearTimeout(still);
      still = setTimeout(() => finish.current(), STILL_ENDS_MS);
    };
    const done = (state: CubeState | null) => {
      if (state && doneColours(state, wanted, shape).length > 0) setTimeout(() => finish.current(), 0);
    };
    if (plan) wait();
    // Done by a turn made before this listened.
    else done(getCubeSnapshot().state);
    const off = subscribeTurns((turn) => {
      if (plan) wait();
      else done(turn.state);
    });
    return () => {
      off();
      if (still) clearTimeout(still);
    };
  }, [cubeRunning, plan, wanted, shape]);

  // Without one: a tap starts the inspection, then hold, let go, press to stop, and say how it went.
  const tapToInspect = mounted && !connected && scramble !== null && result === null && inspecting === null && run === null && report === null;
  const startInspection = useCallback((at: number) => setInspecting(at), []);
  const hold = useHoldTimer({
    active: mounted && !connected && scramble !== null && result === null && report === null && !tapToInspect,
    state: run?.by === 'hand' ? 'running' : 'idle',
    pressOnNext: false,
    // The plan ends and the turning begins at one moment, the release.
    onStart: (at) => {
      setRun({ by: 'hand', since: at, planMs: inspecting === null ? null : Math.max(0, at - inspecting) });
      setInspecting(null);
    },
    onStop: (at) => {
      if (sample !== 'today') pressesSettle(at);
      if (run?.by === 'hand') setReport({ planMs: run.planMs, execMs: handTime(run.since, at, performance.now()) });
      setRun(null);
    },
    onAbort: () => setRun(null),
    onNext: () => {},
  });
  useSpacebar(startInspection, tapToInspect);
  useSpacebar(() => finish.current(), cubeRunning);
  useNativeTimer(run !== null || inspecting !== null, () => { setRun(null); setInspecting(null); cubeSolve.restart(); });
  useKeepAwake(connected);

  // The inspection: from the cube ready, or the tap.
  const inspectionSince = cubeReady ? screen?.readySince ?? null : inspecting;
  const limitMs = plan ? s.crossLimit * 1000 : 0;
  const timeUp = useTimeUp(inspectionSince, limitMs);
  const blind = plan && result === null && (run !== null || report !== null || timeUp);

  // For the developer cube: the scramble still to make, and the fewest moves for the colour wanted.
  const fewestWay = solutions?.find((x) => x.colour === wanted[0]);
  useOfferTestCubeMoves(!byCube || !scramble ? [] : [
    { kind: 'scramble', alg: screen?.phase === 'scramble' ? remainingGuide(screen.tokens, screen) : '', grip: settings.frame },
    ...(fewestWay ? [{ kind: 'solution' as const, alg: [fewestWay.rotation, ...fewestWay.moves].filter(Boolean).join(' '), grip: settings.frame }] : []),
    { kind: 'unscramble', alg: invertAlg(scramble), grip: settings.frame },
  ]);

  const goNext = useCallback(() => {
    if (sessionDone) setSessionOf({ id: newId(), key: sessionKey });
    if (way === 'given' && colours.length > 1) setGiven(colours[Math.floor(Math.random() * colours.length)]);
    setResult(null);
    next();
  }, [sessionDone, sessionKey, way, colours, next]);
  useSpacebar(goNext, result !== null);

  if (!mounted) return null;

  const badge = <ColourBadge drill={drill} shape={shape} way={way} colours={wanted} />;
  const useGuide = plan ? USE_GUIDES.crossPlan : USE_GUIDES.colourNeutral;

  if (result) {
    const nextLabel = t(sessionDone ? 'drills.newSession' : 'trainer.noScramble.next');
    return (
      <div data-ui="CrossDrill.result" className="mx-auto w-full max-w-3xl space-y-area">
        {/* The line names a figure the result shows: Over with the moves counted (a smart cube), else Plan and Exec. */}
        <DrillResultGuide summary={result.attempt.moves !== undefined ? 'drillGuide.cross.result' : 'drillGuide.cross.result.time'} rows={[
          ...(result.attempt.moves !== undefined ? [['Moves', 'drillGuide.cross.moves']] as const : []),
          ...(result.attempt.fewest !== undefined ? [['Fewest', 'drillGuide.cross.fewest']] as const : []),
          ...(result.attempt.moves !== undefined ? [['Over', 'drillGuide.cross.over']] as const : []),
          ...(result.attempt.planMs !== null ? [['Plan', 'drillGuide.cross.plan']] as const : []),
          ['Exec', 'drillGuide.cross.exec'], ['Solved', 'drillGuide.cross.solved'],
        ]} />
        {strip && (
          <StripPortal primary>
            <button type="button" onClick={goNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
          </StripPortal>
        )}
        <AttemptResult result={result} drill={drill} action={!strip && (
          <button type="button" onClick={goNext} className={buttonClass('primary')}>
            {nextLabel}
            <KeyHint>Space</KeyHint>
          </button>
        )} />
        <Session attempts={sessionAttempts} drill={drill} colours={colours} done={sessionDone} />
      </div>
    );
  }

  const cubeView = blind ? <Blindfold /> : (() => {
    const state = connected && cube.state ? cube.state : start?.state;
    if (!state) return null;
    const move = connected && screen?.phase === 'scramble' ? screen.nextMove : { frame: settings.frame, alg: '' };
    return <VirtualCube practice={null} holding={null} guide={{ state, move }} still className="h-full w-full" />;
  })();
  // The guide band keeps its place, hidden, from the inspection to the report, so the cube stays as large.
  const ROOM = GUIDED_ROOM;
  const hiddenGuide = <DrillUseGuide guide={useGuide} hidden />;

  if (report && sample === 'today') {
    // By hand: the timer stopped, say whether it is done (choosing, in which colour).
    return (
      <SolveFrame label={t('drills.cross.report')} guide={hiddenGuide} cube={<Blindfold open />} cubeSize="large" className={ROOM}
        head={(
          <DigitsArea over={badge} under={report.planMs !== null && <span className="text-faint">{t('drills.cross.planned', { time: formatSolveTime(report.planMs) })}</span>}>
            <TimerDigits ms={report.execMs} />
          </DigitsArea>
        )}
        tail={<Report way={way} colours={wanted} onSay={(colour, solved) => record({ by: 'hand', colour, solved, planMs: report.planMs, execMs: report.execMs }, null)} />}
      />
    );
  }

  if (sample === 'today' && (run || inspectionSince !== null || (hold.phase !== 'idle'))) {
    const holding = run === null && (hold.phase === 'pressed' || hold.phase === 'armed');
    const target = plan && s.crossTarget && fewest[wanted[0]] !== undefined ? fewest[wanted[0]]! : null;
    const under = run ? (cubeRunning ? t(plan ? 'drills.cross.running.blind' : 'drills.cross.running.cube') : (
      <>
        <span className="keyboard:hidden">{t('drills.cross.running.touch')}</span>
        <span className="hidden keyboard:inline">{t('drills.cross.running.hand')}</span>
      </>
    ))
      : timeUp ? t('drills.cross.timeUp')
        : target !== null ? t('drills.cross.target', { count: target }) : null;
    return (
      <SolveFrame
        label={t('drills.cross.planning')}
        guide={hiddenGuide}
        onPress={cubeRunning ? (event) => { onlyStops(event.nativeEvent); finish.current(); } : run === null && !connected ? hold.pressProps.onPointerDown : undefined}
        cube={cubeView}
        cubeSize="large"
        className={ROOM}
        head={(
          <DigitsArea over={badge} under={under && <span className={timeUp && !run ? NOTICE_TEXT : run ? 'text-secondary' : 'text-faint'}>{under}</span>}>
            {run ? <Running since={run.since} /> : holding ? <TimerDigits ms={0} tone={toneOf(hold.phase)} />
              : <Countdown since={inspectionSince ?? 0} limitMs={limitMs} />}
          </DigitsArea>
        )}
        tail={cubeRunning ? (
          <button type="button" onClick={() => finish.current()} className={buttonClass('secondary')}>{t(plan ? 'drills.cross.end' : 'drills.cross.giveUp')}</button>
        ) : null}
      />
    );
  }

  const controls = plan ? (
    <div data-ui="CrossDrill.controls" className="flex w-full flex-wrap items-center justify-center gap-x-part gap-y-item">
      {sample === 'today' && <div className="flex w-full justify-center">{badge}</div>}
      <Segmented label={t('drills.cross.shape')} value={shape} onChange={(value: CrossShape) => setDrillSettings({ crossShape: value })}
        options={[{ value: 'cross', label: 'Cross' }, { value: 'xcross', label: X_CROSSES[0] }]} />
      <Segmented label={t('drills.cross.limit')} value={String(s.crossLimit)} onChange={(value) => setDrillSettings({ crossLimit: value === '0' ? 0 : 15 })}
        options={[{ value: '15', label: t('drills.cross.limit15') }, { value: '0', label: t('drills.cross.noLimit') }]} />
      <label className="inline-flex items-center gap-item text-read text-body">
        <Switch checked={s.crossTarget} onChange={(on) => setDrillSettings({ crossTarget: on })} label={t('drills.cross.showTarget')} />
        {t('drills.cross.showTarget')}
      </label>
    </div>
  ) : (
    <div data-ui="CrossDrill.controls" className="flex w-full flex-wrap items-center justify-center gap-x-part gap-y-item">
      {sample === 'today' && <div className="flex w-full justify-center">{badge}</div>}
      <Segmented label={t('drills.neutral.set')} value={s.neutralSet} onChange={(value: ColourSet) => setDrillSettings({ neutralSet: value })}
        options={[{ value: 'one', label: t('drills.neutral.one') }, { value: 'pair', label: t('drills.neutral.pair') }, { value: 'all', label: t('drills.neutral.all') }]} />
      <Segmented label={t('drills.neutral.way')} value={way} onChange={(value: NeutralWay) => setDrillSettings({ neutralWay: value })}
        options={[{ value: 'given', label: t('drills.neutral.given') }, { value: 'choose', label: t('drills.neutral.choose') }]} />
    </div>
  );
  const rerouted = byCube && screen?.routeKind === 'reroute';
  const tokens = rerouted ? screen!.tokens : scramble?.split(' ') ?? [];
  const done = !byCube || !screen ? null : screen.phase === 'ready' ? tokens.length : screen.routeKind === null ? null : screen.doneTokens;
  const cubeStatus = byCube && scramble ? cubeSolveStatus(screen, cube.state !== null) : null;
  // How to start without a cube is the guide band's.
  const status = cubeStatus ? (cubeStatus === 'solve.cube.syncing' || cubeStatus === 'solve.cube.routing' ? <Loader label={t(cubeStatus)} /> : t(cubeStatus)) : null;
  if (sample !== 'today') {
    const state = connected && cube.state ? cube.state : start?.state;
    const target = plan && s.crossTarget && inspectionSince !== null && fewest[wanted[0]] !== undefined ? fewest[wanted[0]]! : null;
    const waiting = !run && !report && inspectionSince === null && hold.phase === 'idle';
    return (
      <>
        <DrillSampleSwitch />
        <DrillSample view={scramble ?? ''} by={connected && run?.by !== 'hand' ? 'cube' : 'hand'} frame={t(plan ? 'drills.cross.title' : 'drills.neutral.title')} label={t('drills.cross.planning')}
          over={(
            <div className={`flex flex-col gap-part ${waiting ? '' : 'invisible'}`}>
              <DrillUseGuide guide={useGuide} />
              {controls}
            </div>
          )}
          head={(
            <ScrambleHead action={<CubeConnection />} scramble={scramble} failed={failed} tokens={tokens} done={done} undo={byCube && screen?.phase === 'scramble' ? screen.undo : ''} rerouted={rerouted}
              lines={3} title={t('solve.scramble.section')} foot={<div className="mt-pair flex justify-center">{badge}</div>} />
          )}
          guide={state ? { state, move: connected && screen?.phase === 'scramble' ? screen.nextMove : { frame: settings.frame, alg: '' } } : null}
          cover={blind && <Blindfold open={report !== null} />}
          ready={byCube ? cubeReady : scramble !== null} inspect={tapToInspect} inspectionSince={inspectionSince} limitMs={limitMs} timingSince={run?.since ?? null} hold={hold.phase}
          lapMs={drillLapMs(data.cross.filter((a) => a.drill === drill && a.shape === shape).map((a) => a.execMs))}
          onPress={connected || run || !scramble ? undefined : tapToInspect ? (event) => { event.preventDefault(); startInspection(pressMoment(event.nativeEvent)); } : hold.pressProps.onPointerDown}
          onStop={cubeRunning ? (event) => { onlyStops(event.nativeEvent); finish.current(); } : undefined}
          row={cubeRunning ? <button type="button" onClick={() => finish.current()} className={buttonClass('secondary')}>{t(plan ? 'drills.cross.end' : 'drills.cross.giveUp')}</button>
            : timeUp && !run ? <span className={`text-read ${NOTICE_TEXT}`}>{t('drills.cross.timeUp')}</span>
              : target !== null && !run ? <span className="text-read text-faint">{t('drills.cross.target', { count: target })}</span>
                : status && waiting && <span className={GUIDE}>{status}</span>}
          result={report && (
            <ResultRows over={report.planMs !== null && t('drills.cross.planned', { time: formatSolveTime(report.planMs) })}
              time={<SampleTime em={timerDigitsEm({ ms: report.execMs })}><TimerDigits size="inherit" ms={report.execMs} /></SampleTime>}
              buttons={<Report way={way} colours={wanted} onSay={(colour, solved) => record({ by: 'hand', colour, solved, planMs: report.planMs, execMs: report.execMs }, null)} />} />
          )} />
      </>
    );
  }
  return (
    <SolveFrame
      label={t(plan ? 'drills.cross.title' : 'drills.neutral.title')}
      guide={<DrillUseGuide guide={useGuide} />}
      onPress={tapToInspect ? (event) => { event.preventDefault(); startInspection(pressMoment(event.nativeEvent)); } : undefined}
      pressNear
      cube={cubeView}
      cubeSize="large"
      className={ROOM}
      head={(
        <ScrambleHead
          toolbar={controls}
          toolbarWidth="panel"
          action={<CubeConnection />}
          scramble={scramble}
          failed={failed}
          tokens={tokens}
          done={done}
          undo={byCube && screen?.phase === 'scramble' ? screen.undo : ''}
          rerouted={rerouted}
          status={status}
          lines={3}
          title={t('solve.scramble.section')}
        />
      )}
    />
  );
}

/** The colour (or colours) to solve the cross in, a mark of each and its name, plain to see at the screen's top. */
function ColourBadge({ drill, shape, way, colours }: { drill: Drill; shape: CrossShape; way: NeutralWay; colours: readonly CubeColour[] }) {
  const { t } = useT();
  const name = shape === 'xcross' ? X_CROSSES[0] : 'Cross';
  return (
    <span data-ui="CrossDrill.colour" className={`inline-flex items-center gap-item font-semibold text-body ${drill === 'neutral' && way === 'given' ? 'text-lead' : 'text-read'}`}>
      <span className="flex gap-pair">
        {colours.map((c) => <CrossColourMark key={c} colour={c} className={drill === 'neutral' && way === 'given' ? 'size-5' : 'size-3.5'} />)}
      </span>
      {way === 'choose' ? t('drills.neutral.chooseFrom', { name }) : t('drills.cross.colour', { colour: t(COLOUR_LABEL[colours[0]]), name })}
    </span>
  );
}

/** In the cube's place while solving without looking: nothing to see. */
function Blindfold({ open = false }: { open?: boolean }) {
  const { t } = useT();
  return (
    <div data-ui="CrossDrill.blind" className="flex h-full w-full flex-col items-center justify-center gap-part rounded-surface bg-zinc-100 text-faint dark:bg-zinc-800/70">
      <Icon className="size-10">
        {open ? <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>
          : <><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></>}
      </Icon>
      <span className={`px-area text-center ${GUIDE}`}>{t(open ? 'drills.cross.check' : 'drills.cross.eyesClosed')}</span>
    </div>
  );
}

function Running({ since }: { since: number }) {
  const now = useNow(true);
  return <TimerDigits ms={Math.max(0, now - since)} />;
}

/** The inspection: seconds left of the limit, or gone by with none. */
function Countdown({ since, limitMs }: { since: number; limitMs: number }) {
  const now = useNow(true);
  const gone = Math.max(0, now - since);
  const text = limitMs > 0 ? String(Math.max(0, Math.ceil((limitMs - gone) / 1000))) : String(Math.floor(gone / 1000));
  return <TimerDigits text={text} />;
}

/** By hand: solved or not (choosing, solved in which colour). */
function Report({ way, colours, onSay }: { way: NeutralWay; colours: readonly CubeColour[]; onSay: (colour: CubeColour | null, solved: boolean) => void }) {
  const { t } = useT();
  const say = (colour: CubeColour | null, solved: boolean) => { selectionHaptic(); onSay(colour, solved); };
  return (
    <div data-ui="CrossDrill.report" className="flex flex-wrap items-center justify-center gap-item">
      {way === 'choose' && colours.length > 1 ? colours.map((c) => (
        <button key={c} type="button" onClick={() => say(c, true)} aria-label={t('drills.cross.solvedIn', { colour: t(COLOUR_LABEL[c]) })}
          title={t('drills.cross.solvedIn', { colour: t(COLOUR_LABEL[c]) })} className={iconButtonClass()}>
          <CubeColourMark colour={c} className="size-5 rounded-mark" />
        </button>
      )) : (
        <button data-ui="CrossDrill.solved" type="button" onClick={() => say(colours[0], true)} className={buttonClass('primary')}>{t('drills.cross.solved')}</button>
      )}
      <button data-ui="CrossDrill.notSolved" type="button" onClick={() => say(way === 'choose' && colours.length > 1 ? null : colours[0], false)}
        className={buttonClass('secondary')}>{t('drills.cross.notSolved')}</button>
    </div>
  );
}

const SOLVED_FILL = 'bg-emerald-600 dark:bg-emerald-500';
const FEWEST_FILL = 'bg-sky-600 dark:bg-sky-500';
const PLAN_FILL = 'bg-zinc-400 dark:bg-zinc-500';
const EXEC_FILL = 'bg-emerald-600 dark:bg-emerald-500';
const MISSED_FILL = 'bg-rose-500 dark:bg-rose-400';

/** One attempt: how it went, its figures, your moves beside the fewest (and, for colour neutrality, every colour's), both to play. */
function AttemptResult({ result, drill, action }: { result: Result; drill: Drill; action: ReactNode }) {
  const { t } = useT();
  const { attempt, fewest, colours } = result;
  const over = attempt.solved && attempt.moves !== undefined && attempt.fewest !== undefined ? attempt.moves - attempt.fewest : null;
  const best = easiest(fewest, colours);
  const verdict = attempt.solved ? 'drills.cross.verdict.solved' : attempt.broke ? 'drills.cross.verdict.broke' : 'drills.cross.verdict.missed';
  const tone = attempt.solved ? DONE_TEXT : attempt.broke ? NOTICE_TEXT : ERROR_TEXT;
  const choseLonger = drill === 'neutral' && attempt.way === 'choose' && attempt.colour && best.count !== null && attempt.fewest !== undefined && attempt.fewest > best.count;
  const time = (ms: number) => formatSolveTime(ms);
  return (
    <section data-ui="CrossDrill.attempt" className={`${CARD} flex flex-col items-center gap-area p-surface`}>
      <div className="flex flex-col items-center gap-pair text-center">
        <p data-ui="CrossDrill.verdict" className={`text-lead font-semibold ${tone}`}>
          {t(verdict, { moves: attempt.madeAt ?? '' })}
        </p>
        {attempt.colour && <ColourBadge drill={drill} shape={attempt.shape} way="given" colours={[attempt.colour]} />}
        {choseLonger && (
          <p data-ui="CrossDrill.easier" className={`text-read ${NOTICE_TEXT}`}>
            {t('drills.neutral.easier', { colour: best.colours.map((c) => t(COLOUR_LABEL[c])).join(', '), count: best.count! })}
          </p>
        )}
      </div>
      <Figures fill className="w-full max-w-xl">
        {attempt.moves !== undefined && <Figure label="Moves" value={attempt.moves} />}
        {attempt.fewest !== undefined && <Figure label="Fewest" value={attempt.fewest} />}
        {attempt.moves !== undefined && <Figure label="Over" value={over === null ? '–' : `+${over}`} />}
        {attempt.planMs !== null && <Figure label="Plan" value={time(attempt.planMs)} />}
        <Figure label="Exec" value={time(attempt.execMs)} />
      </Figures>
      <div className="grid w-full gap-area md:grid-cols-2">
        <MovesChart result={result} drill={drill} />
        <RowChart ui="CrossDrill.time" title={t('drills.cross.chart.time')} unit="s" legend={[]}
          rows={[
            ...(attempt.planMs !== null ? [{ key: 'plan', label: 'Plan', segments: [{ value: attempt.planMs / 1000, className: PLAN_FILL }], text: time(attempt.planMs) }] : []),
            { key: 'exec', label: 'Exec', segments: [{ value: attempt.execMs / 1000, className: EXEC_FILL }], text: time(attempt.execMs) },
          ]} />
      </div>
      <Ways result={result} />
      {action}
    </section>
  );
}

/** The moves: the fewest beside yours; for colour neutrality, each colour's fewest (the shortest marked). */
function MovesChart({ result, drill }: { result: Result; drill: Drill }) {
  const { t } = useT();
  const { attempt, fewest, colours } = result;
  const best = easiest(fewest, colours);
  const rows: Row[] = [];
  const legend: KeyItem[] = [];
  if (drill === 'neutral') {
    // Every colour's, so the shortest shows; the colours drawn from first.
    const order = [...colours, ...(['white', 'yellow', 'green', 'blue', 'red', 'orange'] as const).filter((c) => !colours.includes(c))];
    for (const c of order) {
      if (fewest[c] === undefined) continue;
      const shortest = best.colours.includes(c);
      rows.push({
        key: c, strong: c === attempt.colour,
        label: <><CrossColourMark colour={c} className="size-3" />{t(COLOUR_LABEL[c])}</>,
        segments: [{ value: fewest[c]!, className: shortest ? FEWEST_FILL : colours.includes(c) ? PLAN_FILL : 'bg-zinc-300 dark:bg-zinc-600' }],
        text: String(fewest[c]),
      });
    }
    legend.push({ label: t('drills.neutral.legend.shortest'), className: FEWEST_FILL });
  } else if (attempt.fewest !== undefined) {
    rows.push({ key: 'fewest', label: 'Fewest', segments: [{ value: attempt.fewest, className: FEWEST_FILL }], text: String(attempt.fewest) });
  }
  if (attempt.moves !== undefined) {
    rows.push({ key: 'yours', strong: true, label: t('drills.cross.yours'), segments: [{ value: attempt.moves, className: attempt.solved ? SOLVED_FILL : MISSED_FILL }], text: String(attempt.moves) });
    legend.push({ label: t(attempt.solved ? 'drills.cross.legend.solved' : 'drills.cross.legend.missed'), className: attempt.solved ? SOLVED_FILL : MISSED_FILL });
  }
  if (rows.length === 0) return <div />;
  return <RowChart ui="CrossDrill.moves" title={t(drill === 'neutral' ? 'drills.neutral.chart.colours' : 'drills.cross.chart.moves')} unit={t('drills.cross.unit.moves')} legend={legend} rows={rows} />;
}

/** The fewest moves (and yours) written out, each to play on a cube from the scramble. */
function Ways({ result }: { result: Result }) {
  const { t } = useT();
  const { attempt, start, solutions, turns, fewest, colours } = result;
  const best = easiest(fewest, colours);
  const ways = useMemo(() => {
    const out: { key: string; label: ReactNode; rotation: string; moves: string[]; steps: PlaySteps }[] = [];
    const shown = new Set<CubeColour>();
    for (const c of [attempt.colour, ...best.colours]) {
      if (!c || shown.has(c)) continue;
      const way = solutions.find((x) => x.colour === c);
      if (!way) continue;
      shown.add(c);
      out.push({ key: `fewest-${c}`, label: <><CrossColourMark colour={c} className="size-3" />Fewest</>, rotation: way.rotation, moves: way.moves, steps: rotatedSteps(start, way.frame, way) });
    }
    if (turns && turns.length > 0) {
      const colour = attempt.colour ?? best.colours[0] ?? 'white';
      const down = turnedDown(start.frame, colour);
      const moves = turns.map((turn) => userNotation(down.frame, turn.face, turn.amount));
      out.push({ key: 'yours', label: t('drills.cross.yours'), rotation: down.rotation, moves, steps: rotatedSteps(start, down.frame, { rotation: down.rotation, moves, turns }) });
    }
    return out;
  }, [attempt.colour, best.colours, solutions, start, turns, t]);
  const play = useStepsPlay(start, ways.map((w) => w.steps));
  if (ways.length === 0) return null;
  const guide = play.guide ?? { state: start.state, move: { frame: start.frame, alg: '' } };
  return (
    <div data-ui="CrossDrill.ways" className="flex w-full flex-col items-center gap-part sm:flex-row sm:items-center">
      <div className="size-36 shrink-0 sm:size-40">
        <VirtualCube practice={null} holding={null} guide={guide} still className="h-full w-full" />
      </div>
      <div className="w-full min-w-0 divide-y divide-zinc-200 dark:divide-zinc-800">
        {ways.map((way, i) => (
          <div key={way.key} data-ui="CrossDrill.way" className={`grid grid-cols-[auto_5.5rem_minmax(0,1fr)_auto] items-center gap-x-item py-pair ${play.index === i ? 'bg-zinc-50 dark:bg-zinc-800/50' : ''}`}>
            <button type="button" onClick={() => play.toggle(i)} aria-pressed={play.playing === i}
              aria-label={t(play.playing === i ? 'solve.stage.stop' : 'solve.optimalCross.play')} title={t(play.playing === i ? 'solve.stage.stop' : 'solve.optimalCross.play')}
              className={iconButtonClass()}>
              {play.playing === i ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
            </button>
            <span className="flex items-center gap-pair text-note font-medium text-body">{way.label}</span>
            <span translate="no" className="min-w-0 break-words font-mono text-read text-body">
              {way.rotation && <span className="text-faint">{way.rotation} </span>}
              {way.moves.join(' ')}
            </span>
            <span className="text-right font-mono text-read font-semibold tabular-nums text-body">{way.moves.length}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The session so far: its figures, each attempt's moves over the fewest and its time, and for colour neutrality each colour's. */
function Session({ attempts, drill, colours, done }: { attempts: readonly CrossAttempt[]; drill: Drill; colours: readonly CubeColour[]; done: boolean }) {
  const { t } = useT();
  const summary = crossSummary(attempts);
  const anyMoves = attempts.some((a) => a.moves !== undefined);
  const time = (ms: number | null) => (ms === null ? '–' : formatSolveTime(ms, { average: true }));
  const timeLegend: KeyItem[] = [{ label: 'Plan', className: PLAN_FILL }, { label: 'Exec', className: EXEC_FILL }];
  const perColour = drill === 'neutral' ? byColour(attempts, colours) : [];
  return (
    <Panel title={t(done ? 'drills.sessionDone' : 'drills.session')} icon={<Icon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Icon>}
      aside={<span className="font-mono text-note tabular-nums text-faint">{Math.min(attempts.length, SESSION_LENGTH)} / {SESSION_LENGTH}</span>}>
      <div data-ui="CrossDrill.session" className={`${CARD} flex flex-col gap-area p-surface`}>
        <Figures fill>
          <Figure label="Solved" value={`${Math.round(summary.share * 100)}%`} />
          {anyMoves && <Figure label="Over" value={summary.overMean === null ? '–' : `+${summary.overMean.toFixed(1)}`} />}
          <Figure label="Plan" value={time(summary.planMean)} />
          <Figure label="Exec" value={time(summary.execMean)} />
        </Figures>
        <div className="grid w-full gap-area md:grid-cols-2">
          {anyMoves && (
            <ColumnChart ui="CrossDrill.overTrend" title={t('drills.cross.chart.over')} places={SESSION_LENGTH}
              legend={[{ label: t('drills.cross.legend.solved'), className: SOLVED_FILL }, { label: t('drills.cross.legend.missedMark'), className: '' }]} max={3}
              columns={attempts.map((a) => (a.solved && a.moves !== undefined && a.fewest !== undefined
                ? { segments: [{ value: a.moves - a.fewest, className: SOLVED_FILL }], text: `+${a.moves - a.fewest}` }
                : { segments: [], text: a.solved ? '✓' : '×' }))} />
          )}
          <ColumnChart ui="CrossDrill.timeTrend" title={t('drills.cross.chart.timeTrend')} places={SESSION_LENGTH} legend={timeLegend} max={1}
            columns={attempts.map((a) => ({
              segments: [...(a.planMs !== null ? [{ value: a.planMs / 1000, className: PLAN_FILL }] : []), { value: a.execMs / 1000, className: a.solved ? EXEC_FILL : MISSED_FILL }],
              text: a.solved ? '' : '×',
            }))} />
        </div>
        {drill === 'neutral' && perColour.some((c) => c.count > 0) && (
          <div className="grid w-full gap-area md:grid-cols-2">
            <RowChart ui="CrossDrill.colourTime" title={t('drills.neutral.chart.colourTime')} unit="s" legend={timeLegend}
              rows={perColour.filter((c) => c.count > 0).map((c) => ({
                key: c.colour,
                label: <><CrossColourMark colour={c.colour} className="size-3" />{t(COLOUR_LABEL[c.colour])}<span className="text-faint">×{c.count}</span></>,
                segments: [{ value: (c.planMean ?? 0) / 1000, className: PLAN_FILL }, { value: (c.execMean ?? 0) / 1000, className: EXEC_FILL }],
                text: formatSolveTime((c.planMean ?? 0) + (c.execMean ?? 0), { average: true }),
              }))} />
            {anyMoves && (
              <RowChart ui="CrossDrill.colourOver" title={t('drills.neutral.chart.colourOver')} unit={t('drills.cross.unit.moves')} max={2}
                legend={[]}
                rows={perColour.filter((c) => c.count > 0).map((c) => ({
                  key: c.colour,
                  label: <><CrossColourMark colour={c.colour} className="size-3" />{t(COLOUR_LABEL[c.colour])}</>,
                  segments: [{ value: c.overMean ?? 0, className: SOLVED_FILL }],
                  text: c.overMean === null ? '–' : `+${c.overMean.toFixed(1)}`,
                }))} />
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
