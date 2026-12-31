'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { useCubeSolve } from '@/hooks/useCubeSolve';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useF2LRandomSelection } from '@/hooks/useF2LRandomSelection';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { handTime } from '@/lib/hold-timer';
import { useMounted } from '@/hooks/useMounted';
import { useKeepAwake } from '@/hooks/useNativeTimer';
import { useCaseHolding } from '@/hooks/usePracticeSettings';
import { usePracticeSetup } from '@/hooks/usePracticeSetup';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import {
  addSlotAttempt, getServerSnapshot, getSnapshot, newId, setDrillSettings, subscribe, type SlotAttempt, type SlotsWay,
} from '@/lib/drills/drill-store';
import { backOverFront, isBackSlot, regripCounter, SLOT_SESSION, slotPlan, wrongSlotOf } from '@/lib/drills/f2l-slots';
import { drillMoves, readLookahead, type DrillMove, type LookaheadReading, type TimedQuarter } from '@/lib/drills/lookahead';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import { algorithmInPlace, bottomOf, type F2LSlotPlace } from '@/lib/f2l-slot';
import { invertAlg } from '@/lib/invert-alg';
import { holdingColours, holdingFrame } from '@/lib/smart-cube/holding';
import { subscribeGyro, subscribeTurns } from '@/lib/smart-cube-store';
import { scrambleState } from '@/lib/solve/scramble';
import { timerFaceOf } from '@/lib/solve/solve-screen';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { pressesSettle } from '@/lib/stop-press';
import { remainingGuide } from '@/lib/test-cube-hints';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { Figure, Figures } from '../Figure';
import { cubeSolveStatus, ScrambleHead, SolveFrame, TimerHead } from '../SolveScreens';
import { SolveScale } from '../SolveScale';
import { CubeConnection } from '../SolveToolbar';
import { StripPortal, useSideStrip } from '../SideStrip';
import { buttonClass, CARD, DONE_TEXT, ERROR_TEXT, GUIDE, Icon, KeyHint, Loader, NextIcon, Panel, primaryIconButtonClass, Segmented, Select } from '../ui';
import { VirtualCube } from '../VirtualCube';
import { DrillTimeline } from './DrillCharts';
import { DrillResultGuide, DrillUseGuide, USE_GUIDES } from './DrillGuide';
import { drillLapMs, DrillSample, DrillSampleSwitch } from './DrillSample';
import { useDevOnly } from './F2LLookaheadDrill';
import { SlotCompare, SlotTrend } from './SlotCharts';

// The F2L four-slot drill (developer mode only for now, docs/drills.md): one
// case set up in each of the four slots in turn (a round), in a random
// order, the cross and the other slots solved and the cube held the same
// way throughout (the F2L list's holding: its top, its slot colours in
// front-right), so the pair goes into each slot without turning the cube
// over. Three rounds make a session. On a smart cube the setup is guided and
// each attempt read: the slot the pair went to, its time, moves, stops and,
// on a cube with a gyro, the regrips; without one, a timer. The session ends
// with the slots compared.

/** A pair in another slot is judged once the cube has been still this long. */
const SETTLE_MS = 1200;

interface Planned { caseId: F2LId; place: F2LSlotPlace; seed: number }
interface Session { id: string; way: SlotsWay; plan: Planned[]; index: number }
interface Shown { attempt: SlotAttempt; moves?: DrillMove[]; reading?: LookaheadReading }

export function F2LSlotsDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <Suspense fallback={null}><SlotsScreens /></Suspense>;
}

const caseName = (id: F2LId) => `F2L ${F2L_DEFINITIONS[id].number}`;

function SlotsScreens() {
  const { t } = useT();
  const mounted = useMounted();
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { slotsWay: way, slotsSet, slotsCase } = data.settings;
  const selection = useF2LRandomSelection();
  const selectedIds = useMemo(() => F2L_IDS.filter((id) => selection.selected.has(id)), [selection.selected]);
  const useSelected = slotsSet === 'selected' && selectedIds.length > 0;
  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const strip = useSideStrip();

  // A case named in the address (the Drills list's advice, `?case=F2L-23`): that case alone.
  const named = useSearchParams().get('case');
  useEffect(() => {
    if (named && F2L_IDS.includes(named as F2LId)) setDrillSettings({ slotsSet: 'one', slotsCase: named as F2LId });
  }, [named]);

  const [session, setSession] = useState<Session | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const shownAt = useRef(0);

  const start = () => {
    const random = Math.random;
    const plan = slotPlan(useSelected ? selectedIds : [slotsCase], random).map((p) => ({ ...p, seed: Math.floor(random() * 2 ** 31) }));
    setSession({ id: newId(), way, plan, index: 0 });
    setShown(null);
  };
  const finish = useCallback((attempt: Omit<SlotAttempt, 'id' | 'session' | 'at' | 'way' | 'caseId' | 'place'>, extra: Omit<Shown, 'attempt'> = {}) => {
    if (!session || shown) return;
    const current = session.plan[session.index];
    const full: SlotAttempt = {
      id: newId(), session: session.id, at: new Date().toISOString(), way: session.way, caseId: current.caseId, place: current.place, ...attempt,
    };
    addSlotAttempt(full);
    shownAt.current = performance.now();
    setShown({ attempt: full, ...extra });
  }, [session, shown]);
  const sessionAttempts = session ? data.slots.filter((a) => a.session === session.id) : [];
  const done = session !== null && sessionAttempts.length >= session.plan.length;
  const goNext = useCallback(() => {
    if (!session || !shown) return;
    setShown(null);
    setSession({ ...session, index: session.index + 1 });
  }, [session, shown]);
  // The result shows within the keydown that stopped the timer: its Space waits for the next press.
  const nextBySpace = useCallback((pressedAt: number) => {
    if (pressedAt - shownAt.current > 300) goNext();
  }, [goNext]);
  useSpacebar(nextBySpace, shown !== null);

  if (!mounted) return null;

  if (!session) {
    return (
      <Intro way={way} useSelected={useSelected} selectedCount={selectedIds.length} oneCase={slotsCase} connected={connected} onStart={start} />
    );
  }

  if (done && !shown) {
    return <Summary attempts={sessionAttempts} way={session.way} onAgain={start} onChange={() => setSession(null)} />;
  }

  const current = session.plan[Math.min(session.index, session.plan.length - 1)];
  const progress = (
    <span data-ui="SlotsDrill.progress" className="font-mono text-note tabular-nums text-faint">
      {Math.min(session.index + 1, session.plan.length)} / {session.plan.length}
    </span>
  );

  if (shown) {
    const last = done;
    const nextLabel = t(last ? 'drills.slots.toSummary' : 'trainer.noScramble.next');
    return (
      <div data-ui="SlotsDrill.result" className="mx-auto w-full max-w-3xl space-y-area">
        <DrillResultGuide summary={'drillGuide.slots.result'} rows={shown.attempt.way === 'cube' ? [
          ['Slot', 'drillGuide.slots.place'], ['Time', 'drillGuide.slots.time'], ['Moves', 'drillGuide.slots.moves'], ['Stops', 'drillGuide.lookahead.stops'], ['Regrips', 'drillGuide.slots.regrips'],
        ] : [['Slot', 'drillGuide.slots.place'], ['Time', 'drillGuide.slots.time']]} />
        {strip && (
          <StripPortal primary>
            <button type="button" onClick={goNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
          </StripPortal>
        )}
        <section className={`${CARD} flex flex-col items-center gap-area p-surface`}>
          <AttemptFigures attempt={shown.attempt} />
          {shown.moves && shown.reading && <DrillTimeline moves={shown.moves} reading={shown.reading} />}
          <Verdict attempt={shown.attempt} />
          {!strip && (
            <button data-ui="SlotsDrill.next" type="button" onClick={goNext} className={buttonClass('primary')}>
              {nextLabel}
              <KeyHint>Space</KeyHint>
            </button>
          )}
        </section>
        <Panel title={t('drills.session')} icon={<Icon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Icon>}
          aside={<span className="font-mono text-note tabular-nums text-faint">{sessionAttempts.length} / {session.plan.length}</span>}>
          <div className={`${CARD} space-y-area p-surface`}>
            <SlotTrend attempts={sessionAttempts} total={session.plan.length} />
            <SlotCompare attempts={sessionAttempts} measure="ms" />
          </div>
        </Panel>
      </div>
    );
  }

  const lapMs = drillLapMs(data.slots.filter((a) => a.correct && a.way === session.way).map((a) => a.ms));
  const attemptProps = { lapMs, key: `${session.id}-${session.index}`, planned: current, progress, onDone: finish };
  return session.way === 'cube'
    ? <SolveScale value><CubeAttempt {...attemptProps} /></SolveScale>
    : <SolveScale value><TimerAttempt {...attemptProps} /></SolveScale>;
}

function Intro({ way, useSelected, selectedCount, oneCase, connected, onStart }: {
  way: SlotsWay; useSelected: boolean; selectedCount: number; oneCase: F2LId; connected: boolean; onStart: () => void;
}) {
  const { t } = useT();
  const frame = holdingFrame(useCaseHolding('f2l'));
  const shownCase = useSelected ? null : oneCase;
  const state = useMemo(() => {
    if (!shownCase) return scrambleState('', frame);
    const { auf, rest } = splitF2LAuf(F2L_DEFINITIONS[shownCase].primaryAlg);
    try {
      return scrambleState(buildF2LSetup(shownCase, { auf, body: rest }, 'in-algorithm').scramble, frame);
    } catch {
      return scrambleState('', frame);
    }
  }, [shownCase, frame]);
  return (
    <div className="mx-auto w-full max-w-md space-y-area">
      <DrillUseGuide guide={way === 'cube' ? USE_GUIDES.slotsCube : USE_GUIDES.slotsTimer} />
      <section data-ui="SlotsDrill.intro" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-area p-surface`}>
        <div className="size-48 sm:size-56">
          <VirtualCube practice={null} holding={null} still guide={{ state, move: { frame, alg: '' } }} className="h-full w-full" />
        </div>
        <div className="flex flex-col items-center gap-item">
          <Segmented label={t('drills.slots.way')} value={way} onChange={(value: SlotsWay) => setDrillSettings({ slotsWay: value })}
            options={[{ value: 'timer', label: t('drills.slots.timer') }, { value: 'cube', label: t('drills.slots.cube') }]} />
          <Segmented label={t('drills.slots.set')} value={useSelected ? 'selected' : 'one'}
            onChange={(value) => setDrillSettings({ slotsSet: value === 'selected' ? 'selected' : 'one' })}
            options={[
              { value: 'one', label: t('drills.slots.one') },
              { value: 'selected', label: t('drills.slots.selected', { count: selectedCount }), disabled: selectedCount === 0 },
            ]} />
          {!useSelected && (
            <Select label={t('drills.slots.case')} value={oneCase} onChange={(value: F2LId) => setDrillSettings({ slotsCase: value })}
              options={F2L_IDS.map((id) => ({ value: id, label: caseName(id) }))} className="w-32" />
          )}
        </div>
        {way === 'cube' && !connected ? (
          <div className="flex flex-col items-center gap-item">
            <p className={`text-center ${GUIDE}`}>{t('drills.connect')}</p>
            <CubeConnection />
          </div>
        ) : (
          <button data-ui="SlotsDrill.start" type="button" onClick={onStart} className={buttonClass('primary')}>{t('drills.slots.start')}</button>
        )}
      </section>
    </div>
  );
}

/** The case's plain setup in its slot: the inverse of its starred algorithm (or the primary), a random U turn on top, renamed for the place. */
function usePlannedSetup(planned: Planned, draw: string) {
  const algorithms = useF2LAlgorithms();
  const star = algorithms.starredFor(planned.caseId);
  const primary = splitF2LAuf(F2L_DEFINITIONS[planned.caseId].primaryAlg);
  const auf = star?.auf ?? primary.auf;
  const body = star?.algorithm ?? primary.rest;
  const plain = useMemo(() => {
    const made = buildF2LSetup(planned.caseId, { auf, body }, 'random', seededRandom(planned.seed));
    return algorithmInPlace(made.scramble, planned.place);
  }, [planned, auf, body]);
  return usePracticeSetup({ kind: 'f2l', caseId: planned.caseId, plain, noise: true, draw });
}

function usePlace() {
  const { t } = useT();
  return (place: F2LSlotPlace) => t(`drills.slots.place.${place}`);
}

function TargetLead({ planned, progress }: { planned: Planned; progress: ReactNode }) {
  const place = usePlace();
  return (
    <span data-ui="SlotsDrill.target" data-place={planned.place} className="flex items-center gap-item">
      {progress}
      <span translate="no" className="font-mono text-note font-semibold text-body">{caseName(planned.caseId)}</span>
      <span className="rounded-full bg-emerald-50 px-item text-note font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">{place(planned.place)}</span>
    </span>
  );
}

type Finish = (attempt: Omit<SlotAttempt, 'id' | 'session' | 'at' | 'way' | 'caseId' | 'place'>, extra?: Omit<Shown, 'attempt'>) => void;

/**
 * On a smart cube: the setup guided from wherever the cube is, then timed
 * from the first turn to F2L done (the pair in its slot); the pair still in
 * another slot for a moment is a wrong slot.
 */
function CubeAttempt({ planned, progress, onDone, lapMs }: { planned: Planned; progress: ReactNode; onDone: Finish; lapMs: number }) {
  const sample = useTimerSample();
  const { t } = useT();
  const place = usePlace();
  const cube = useSmartCube();
  const connected = cube.status === 'connected';
  const holding = useCaseHolding('f2l');
  const frame = holdingFrame(holding);
  const colours = holdingColours(holding);
  const setup = usePlannedSetup(planned, `${planned.seed}`);
  const recognition = useRef<number | undefined>(undefined);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const cubeSolve = useCubeSolve({
    mode: 'f2l', cross: bottomOf(colours.top), active: connected, scramble: setup || null, holding: colours,
    onStart: (ms) => {
      recognition.current = ms;
      setStartedAt(performance.now());
    },
    onStop: () => setTimeout(() => end(null), 0),
  });
  const screen = cubeSolve.screen;
  const phase = useRef(screen?.phase ?? null);
  useEffect(() => { phase.current = screen?.phase ?? null; });

  // The quarters from the one that starts the attempt, and the regrips from the cube being ready.
  const quarters = useRef<TimedQuarter[]>([]);
  const regrips = useRef(regripCounter());
  const ended = useRef(false);
  useEffect(() => {
    if (screen?.phase !== 'ready') return;
    quarters.current = [];
    regrips.current = regripCounter();
  }, [screen?.phase]);
  const end = useCallback((wrongPlace: F2LSlotPlace | null) => {
    if (ended.current) return;
    ended.current = true;
    const moves = drillMoves(quarters.current);
    const reading = readLookahead(moves);
    onDone({
      correct: wrongPlace === null, ...(wrongPlace ? { wrongPlace } : {}),
      ms: Math.round(reading.ms), recogMs: recognition.current === undefined ? undefined : Math.round(recognition.current),
      moveCount: reading.moveCount, stops: reading.stops.length, longestGapMs: Math.round(reading.longestGapMs),
      regrips: regrips.current.count,
    }, { moves, reading });
  }, [onDone]);

  useEffect(() => {
    if (!connected) return;
    let settle: ReturnType<typeof setTimeout> | null = null;
    const offTurns = subscribeTurns((turn) => {
      const now = phase.current;
      if (now !== 'ready' && now !== 'running') return;
      quarters.current.push({ face: turn.face, cubeTime: turn.cubeTime, hostTime: turn.hostTime });
      if (settle) clearTimeout(settle);
      settle = null;
      const wrong = wrongSlotOf(turn.state, frame, planned.place);
      if (wrong) settle = setTimeout(() => end(wrong), SETTLE_MS);
    });
    const offGyro = subscribeGyro((q) => {
      if (phase.current === 'ready' || phase.current === 'running') regrips.current.add(q);
    });
    return () => {
      offTurns();
      offGyro();
      if (settle) clearTimeout(settle);
    };
  }, [connected, frame, planned.place, end]);

  // For the developer cube: the setup still to make, and its inverse (the pair into its slot).
  useOfferTestCubeMoves(!setup ? [] : [
    { kind: 'setup', alg: screen?.phase === 'scramble' ? remainingGuide(screen.tokens, screen) : '', grip: frame },
    { kind: 'solution', alg: invertAlg(setup), grip: frame },
  ]);
  useKeepAwake(connected);

  const tokens = screen?.routeKind === 'reroute' ? screen.tokens : setup?.split(' ') ?? [];
  const done = !screen ? null : screen.phase === 'ready' || screen.phase === 'running' ? tokens.length : screen.routeKind === null ? null : screen.doneTokens;
  const cubeStatus = setup ? cubeSolveStatus(screen, cube.state !== null) : null;
  const status = !connected ? t('drills.connect')
    : cubeStatus ? (cubeStatus === 'solve.cube.syncing' || cubeStatus === 'solve.cube.routing' ? <Loader label={t(cubeStatus)} /> : t(cubeStatus))
      : screen?.phase === 'ready' || screen?.phase === 'running' ? t('drills.slots.ready', { place: place(planned.place) }) : null;
  const guide = cube.state ? { state: cube.state, move: screen?.phase === 'scramble' ? screen.nextMove : { frame, alg: '' } } : null;
  const running = screen?.phase === 'running';
  if (sample !== 'today') {
    return (
      <>
        <DrillSampleSwitch />
        <DrillSample by="cube" view={setup ?? ''} setUp frame={t('drills.slots.title')} label={t('drills.slots.title')} lapMs={lapMs} hold="idle" guide={guide}
          ready={screen?.phase === 'ready'} timingSince={running ? startedAt : null}
          head={(
            <ScrambleHead action={<CubeConnection />} scramble={setup} tokens={tokens} done={done} undo={screen?.phase === 'scramble' ? screen.undo : ''} rerouted={screen?.routeKind === 'reroute'}
              lines={3} title={t('practice.setup.section')} foot={<div className="mt-pair flex justify-center"><TargetLead planned={planned} progress={progress} /></div>} />
          )}
          row={running ? <button type="button" onClick={cubeSolve.restart} className={buttonClass('secondary')}>{t('drills.restart')}</button>
            : status && <span className={GUIDE}>{status}</span>} />
      </>
    );
  }
  return (
    <SolveFrame
      label={t('drills.slots.title')}
      cube={guide && <VirtualCube practice={null} holding={null} guide={guide} still className="h-full w-full" />}
      cubeSize="large"
      className="large:[--solve-room:13rem] large:[--solve-tail:2.25rem]"
      head={(
        <ScrambleHead
          toolbar={null}
          lead={<TargetLead planned={planned} progress={progress} />}
          action={<CubeConnection />}
          scramble={setup}
          tokens={tokens}
          done={done}
          undo={screen?.phase === 'scramble' ? screen.undo : ''}
          rerouted={screen?.routeKind === 'reroute'}
          status={status}
          lines={3}
          title={t('practice.setup.section')}
        />
      )}
      tail={screen?.phase === 'running' ? (
        <button type="button" onClick={cubeSolve.restart} className={buttonClass('secondary')}>{t('drills.restart')}</button>
      ) : null}
    />
  );
}

/** Without a cube: the setup shown, set up by hand, then hold, let go and press to stop, as a practice's timer. */
function TimerAttempt({ planned, progress, onDone, lapMs }: { planned: Planned; progress: ReactNode; onDone: Finish; lapMs: number }) {
  const sample = useTimerSample();
  const { t } = useT();
  const place = usePlace();
  const frame = holdingFrame(useCaseHolding('f2l'));
  const setup = usePlannedSetup(planned, `${planned.seed}`);
  const [since, setSince] = useState<number | null>(null);
  const hold = useHoldTimer({
    active: setup !== null,
    state: since !== null ? 'running' : 'idle',
    pressOnNext: false,
    onStart: setSince,
    onStop: (at) => {
      if (since === null) return;
      if (sample !== 'today') pressesSettle(at);
      onDone({ correct: true, ms: handTime(since, at, performance.now()) });
    },
    onAbort: () => setSince(null),
    onNext: () => {},
  });
  const state = useMemo(() => (setup ? scrambleState(setup, frame) : null), [setup, frame]);
  const cubeView = state && <VirtualCube practice={null} holding={null} guide={{ state, move: { frame, alg: '' } }} still className="h-full w-full" />;
  if (sample !== 'today') {
    return (
      <>
        <DrillSampleSwitch />
        <DrillSample by="hand" view={setup ?? ''} frame={t(since !== null ? 'trainer.tapToStopAria' : 'drills.slots.title')} label={t('trainer.hold.aria')} lapMs={lapMs} hold={hold.phase}
          guide={state && { state, move: { frame, alg: '' } }} ready={setup !== null} timingSince={since}
          onPress={setup !== null && since === null ? hold.pressProps.onPointerDown : undefined}
          head={(
            <ScrambleHead scramble={setup} tokens={setup?.split(' ') ?? []} done={null} lines={3} title={t('practice.setup.section')}
              foot={<div className="mt-pair flex justify-center"><TargetLead planned={planned} progress={progress} /></div>} />
          )}
          row={since === null && hold.phase === 'idle' && setup && <span className={GUIDE}>{t('drills.slots.timerReady', { place: place(planned.place) })}</span>} />
      </>
    );
  }
  const timing = hold.phase === 'pressed' || hold.phase === 'armed' || hold.phase === 'running';
  if (timing) {
    return (
      <SolveFrame
        label={t(since !== null ? 'trainer.tapToStopAria' : 'trainer.hold.aria')}
        onPress={since === null ? hold.pressProps.onPointerDown : undefined}
        pressNear
        cube={cubeView}
        cubeSize="large"
        className="large:[--solve-room:13rem] large:[--solve-tail:2.25rem]"
        head={<TimerHead face={timerFaceOf({ inspectionSince: null, hold: hold.phase, timingSince: since })} inspectionSeconds={15} inspectionSince={null} />}
      />
    );
  }
  return (
    <SolveFrame
      label={t('drills.slots.title')}
      onPress={setup !== null ? hold.pressProps.onPointerDown : undefined}
      pressNear
      cube={cubeView}
      cubeSize="large"
      className="large:[--solve-room:13rem] large:[--solve-tail:2.25rem]"
      head={(
        <ScrambleHead
          toolbar={null}
          lead={<TargetLead planned={planned} progress={progress} />}
          scramble={setup}
          tokens={setup?.split(' ') ?? []}
          done={null}
          undo=""
          status={setup ? t('drills.slots.timerReady', { place: place(planned.place) }) : null}
          lines={3}
          title={t('practice.setup.section')}
        />
      )}
    />
  );
}

function AttemptFigures({ attempt }: { attempt: SlotAttempt }) {
  const cube = attempt.way === 'cube';
  return (
    <Figures fill className="w-full max-w-xl">
      <Figure label="Slot" value={<span translate="no">{attempt.place}</span>} />
      <Figure label="Time" value={formatSolveTime(attempt.ms)} />
      {cube && <Figure label="Moves" value={attempt.moveCount ?? '–'} />}
      {cube && <Figure label="Stops" value={attempt.stops ?? '–'} />}
      {cube && <Figure label="Regrips" value={attempt.regrips ?? '–'} />}
    </Figures>
  );
}

/** On a cube: which slot the pair went to, and for a cube without a gyro, that its regrips are not counted. A timer cannot tell. */
function Verdict({ attempt }: { attempt: SlotAttempt }) {
  const { t } = useT();
  const place = usePlace();
  if (attempt.way !== 'cube') return null;
  return (
    <div data-ui="SlotsDrill.verdict" className="flex flex-col items-center gap-pair text-center">
      <p className={`text-read font-medium ${attempt.correct ? DONE_TEXT : ERROR_TEXT}`}>
        {attempt.correct ? t('drills.slots.right', { place: place(attempt.place) }) : t('drills.slots.wrong', { place: place(attempt.wrongPlace ?? attempt.place), meant: place(attempt.place) })}
      </p>
      {attempt.regrips === null && <p className="text-read text-secondary">{t('drills.slots.noGyro')}</p>}
    </div>
  );
}

function Summary({ attempts, way, onAgain, onChange }: { attempts: readonly SlotAttempt[]; way: SlotsWay; onAgain: () => void; onChange: () => void }) {
  const { t } = useT();
  const [measure, setMeasure] = useState<'ms' | 'moves' | 'stops'>('ms');
  const strip = useSideStrip();
  useSpacebar(onAgain, true);
  const wrong = attempts.filter((a) => !a.correct).length;
  const regrips = attempts.map((a) => a.regrips).filter((r): r is number => typeof r === 'number');
  return (
    <div className="mx-auto w-full max-w-xl space-y-area">
      <DrillResultGuide summary={'drillGuide.slots.summary.result'} rows={[
        ['Front', 'drillGuide.slots.front'], ['Back', 'drillGuide.slots.back'],
        ...(way === 'cube' ? [['Wrong slot', 'drillGuide.slots.wrong'], ['Regrips', 'drillGuide.slots.regrips']] as const : []),
      ]} />
      <section data-ui="SlotsDrill.summary" className={`${CARD} mx-auto flex w-full max-w-xl flex-col items-center gap-area p-surface`}>
        {strip && (
          <StripPortal primary>
            <button type="button" onClick={onAgain} aria-label={t('drills.newSession')} title={t('drills.newSession')} className={primaryIconButtonClass()}><NextIcon /></button>
          </StripPortal>
        )}
        <h2 className="text-read font-semibold text-body">{t('drills.sessionDone')}</h2>
        <SummaryFigures attempts={attempts} wrong={wrong} regrips={way === 'cube' && regrips.length ? regrips.reduce((a, b) => a + b, 0) : null} cube={way === 'cube'} />
        <BackLine attempts={attempts} />
        <div className="w-full space-y-area">
          {way === 'cube' && (
            <div className="flex justify-center">
              <Segmented label={t('drills.slots.measure')} value={measure} onChange={setMeasure}
                options={[{ value: 'ms', label: 'Time' }, { value: 'moves', label: 'Moves' }, { value: 'stops', label: 'Stops' }]} />
            </div>
          )}
          <SlotCompare attempts={attempts} measure={measure} />
          <SlotTrend attempts={attempts} total={SLOT_SESSION} />
        </div>
        <div className="flex flex-wrap justify-center gap-item">
          <button type="button" onClick={onChange} className={buttonClass('secondary')}>{t('drills.slots.change')}</button>
          {!strip && <button data-ui="SlotsDrill.again" type="button" onClick={onAgain} className={buttonClass('primary')}>{t('drills.newSession')}</button>}
        </div>
      </section>
    </div>
  );
}

function SummaryFigures({ attempts, wrong, regrips, cube }: { attempts: readonly SlotAttempt[]; wrong: number; regrips: number | null; cube: boolean }) {
  const right = attempts.filter((a) => a.correct);
  const mean = (list: readonly SlotAttempt[]) => (list.length ? list.reduce((s, a) => s + a.ms, 0) / list.length : null);
  const front = mean(right.filter((a) => !isBackSlot(a.place)));
  const back = mean(right.filter((a) => isBackSlot(a.place)));
  return (
    <Figures fill className="w-full">
      <Figure label="Front" value={formatSolveTime(front, { average: true })} />
      <Figure label="Back" value={formatSolveTime(back, { average: true })} />
      {cube && <Figure label="Wrong slot" value={wrong} />}
      {cube && <Figure label="Regrips" value={regrips ?? '–'} />}
    </Figures>
  );
}

/** The back slots against the front, in a line. */
function BackLine({ attempts }: { attempts: readonly SlotAttempt[] }) {
  const { t } = useT();
  const back = backOverFront(attempts);
  if (!back) return null;
  const seconds = formatSolveTime(Math.abs(back.ms), { average: true });
  return (
    <p data-ui="SlotsDrill.back" className="text-center text-read text-secondary">
      {back.ms >= 0
        ? t('drills.slots.backSlower', { seconds, share: Math.round(back.share * 100) })
        : t('drills.slots.backFaster', { seconds })}
    </p>
  );
}
