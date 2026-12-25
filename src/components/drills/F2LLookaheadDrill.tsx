'use client';

import { useRouter } from '@/hooks/useAppNavigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useCubeSolve } from '@/hooks/useCubeSolve';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { useKeepAwake } from '@/hooks/useNativeTimer';
import { useModeScrambleSpec, useScramble } from '@/hooks/useScramble';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useT } from '@/hooks/useT';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import {
  addLookaheadAttempt, getServerSnapshot, getSnapshot, newId, setDrillSettings, subscribe, type LookaheadAttempt,
} from '@/lib/drills/drill-store';
import {
  clampTempo, drillMoves, PASS_ON_BEAT, readLookahead, readMetronome, TEMPO_MAX, TEMPO_MIN, TEMPO_STEP,
  type DrillMove, type LookaheadReading, type MetronomeReading, type TimedQuarter,
} from '@/lib/drills/lookahead';
import { drillParts, stopScene, type DrillPart } from '@/lib/drills/lookahead-moves';
import { keepAudioAwake, startMetronome, type Metronome } from '@/lib/drills/metronome';
import { holdPlayback } from '@/lib/drills/playback-session';
import { invertAlg } from '@/lib/invert-alg';
import { isNativeApp } from '@/lib/native';
import { formatTps } from '@/lib/shown-time';
import { FACE_COLOUR, frameColours, oppositeColour, type ColourHolding } from '@/lib/smart-cube/holding';
import { subscribeTurns } from '@/lib/smart-cube-store';
import { scrambleState } from '@/lib/solve/scramble';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { recordFrame, type SolveRecord } from '@/lib/solve/solve-record';
import { recordStageColours, recordStageSlots, type StageColours } from '@/lib/solve/stage-colours';
import { DEFAULT_MODE_CROSS } from '@/lib/solve/solve-modes';
import { remainingGuide } from '@/lib/test-cube-hints';
import { COLOUR_LABEL } from '../CubeColourMark';
import { Figure, Figures } from '../Figure';
import { cubeSolveStatus, DigitsArea, ScrambleHead, SolveFrame, useNow } from '../SolveScreens';
import { SolveScale } from '../SolveScale';
import { CubeConnection } from '../SolveToolbar';
import { StripPortal, useSideStrip } from '../SideStrip';
import { TimerDigits } from '../TimerDigits';
import { buttonClass, CARD, Icon, iconButtonClass, Loader, NextIcon, Panel, primaryIconButtonClass, Segmented, Switch } from '../ui';
import { VirtualCube } from '../VirtualCube';
import { DrillTimeline, DrillTrend } from './DrillCharts';
import { DrillMoves } from './DrillMoves';
import { DrillResultGuide, DrillUseGuide, GUIDED_ROOM, USE_GUIDES } from './DrillGuide';

// The F2L lookahead drill (developer mode only for now, docs/drills.md):
// from an F2L scramble (the cross solved, the rest random, as F2L Solve
// makes them), solve the first two layers on a smart cube either to a
// metronome, one move a beat, or as slowly as needed without stopping. The
// cube's turns from the first to the one that finishes F2L are read on the
// page's clock (lib/drills/lookahead.ts): the moves on and off the beat,
// the beats without a move, the stops. Ten attempts make a session; each
// is kept on this device only, apart from the solves' records.

/** Attempts in a session. */
export const SESSION_LENGTH = 10;
/** Quarter turns kept to read an attempt from. */
const KEEP_TURNS = 600;

const MINUS = <Icon><path d="M5 12h14" /></Icon>;
const PLUS = <Icon><path d="M12 5v14M5 12h14" /></Icon>;

/** Developer mode only: others are sent to the top page. */
export function useDevOnly(): boolean {
  const router = useRouter();
  const { known, active } = useDevMode();
  useEffect(() => {
    if (known && !active) router.replace('/');
  }, [known, active, router]);
  return active;
}

export function F2LLookaheadDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <SolveScale value><LookaheadScreens /></SolveScale>;
}

interface Result {
  moves: DrillMove[];
  reading: LookaheadReading;
  attempt: LookaheadAttempt;
  /** The moves in notation by pair, and each pair's slot; null when they cannot be told. */
  parts: DrillPart[] | null;
  colours: StageColours;
  /** The attempt as F2L Solve would keep it, to tell the cube at a stop from; null when its turns do not replay. */
  record: SolveRecord | null;
  /** How the cube is held in the notation. */
  held: ColourHolding;
}

function LookaheadScreens() {
  const { t } = useT();
  const mounted = useMounted();
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { lookaheadMode: mode, bpm, beatHaptic } = data.settings;
  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const cubeClock = cube.link?.capabilities.cubeClock ?? true;
  const settings = useSolveSettings('f2l');
  const { scramble, failed, next } = useScramble(useModeScrambleSpec('f2l'));
  // A session is of one way of drilling: choosing the other starts a new one.
  const [sessionOf, setSessionOf] = useState(() => ({ id: newId(), mode }));
  if (sessionOf.mode !== mode) setSessionOf({ id: newId(), mode });
  const session = sessionOf.id;
  const [result, setResult] = useState<Result | null>(null);
  const strip = useSideStrip();

  // Every reported turn with both clocks, to read an attempt from once it stops.
  const turns = useRef<TimedQuarter[]>([]);
  useEffect(() => {
    if (!connected) return;
    return subscribeTurns((turn) => {
      turns.current.push({ face: turn.face, cubeTime: turn.cubeTime, hostTime: turn.hostTime });
      if (turns.current.length > KEEP_TURNS) turns.current.splice(0, turns.current.length - KEEP_TURNS);
    });
  }, [connected]);

  const metronome = useRef<Metronome | null>(null);
  const settingsNow = useRef({ mode, bpm, cubeClock, session });
  useEffect(() => { settingsNow.current = { mode, bpm, cubeClock, session }; });

  const byCube = connected && result === null;
  const cubeSolve = useCubeSolve({
    mode: 'f2l',
    cross: DEFAULT_MODE_CROSS,
    active: byCube,
    scramble,
    holding: settings,
    onStart: () => {},
    onStop: (record) => {
      const count = record.turns?.length ?? 0;
      // Every listener has had the last turn once this runs.
      setTimeout(() => {
        const now = settingsNow.current;
        const quarters = turns.current.slice(-count);
        const moves = drillMoves(quarters);
        const reading = now.mode === 'metronome' && metronome.current
          ? readMetronome(moves, metronome.current.beats, now.bpm, now.cubeClock)
          : readLookahead(moves);
        metronome.current?.stop();
        metronome.current = null;
        const metro = 'beats' in reading ? reading as MetronomeReading : null;
        const attempt: LookaheadAttempt = {
          id: newId(), session: now.session, at: new Date().toISOString(), mode: now.mode,
          ms: Math.round(reading.ms), moveCount: reading.moveCount, tps: reading.tps,
          stops: reading.stops.length, longestGapMs: Math.round(reading.longestGapMs),
          ...(metro ? { bpm: metro.bpm, onBeatShare: metro.onBeatShare, missed: metro.missedCount, passed: metro.passed } : {}),
        };
        addLookaheadAttempt(attempt);
        setResult({ moves, reading, attempt, parts: drillParts(record, moves, reading), colours: recordStageColours(record), record: recordStageSlots(record) && record, held: frameColours(recordFrame(record)) });
      }, 0);
    },
  });
  const screen = cubeSolve.screen;
  const ready = byCube && screen?.phase === 'ready';
  const timing = byCube && screen?.phase === 'running';

  // The metronome runs from the cube's being ready until F2L is done, so the
  // first move can come on a beat; a new tempo starts it again.
  const ticking = mode === 'metronome' && (ready || timing);
  useEffect(() => {
    if (!ticking) return;
    // The beat through the silent switch while it runs (stopping other apps' music), put back when it stops.
    const release = holdPlayback();
    const m = startMetronome({ bpm, sound: true, haptic: beatHaptic });
    metronome.current = m;
    // Stopped, its beats kept: F2L done reads them once every listener has had the last turn.
    return () => { m.stop(); release(); };
  }, [ticking, bpm, beatHaptic]);
  useEffect(() => () => metronome.current?.stop(), []);
  // Any press on the page (connecting, Next, the cube's own buttons...) wakes the beat's audio, and so does coming back to the page.
  useEffect(() => (mode === 'metronome' ? keepAudioAwake() : undefined), [mode]);

  // For the developer cube: the scramble still to make, and F2L solved at its pace.
  useOfferTestCubeMoves(!byCube || !scramble ? [] : [
    { kind: 'scramble', alg: screen?.phase === 'scramble' ? remainingGuide(screen.tokens, screen) : '', grip: settings.frame },
    { kind: 'unscramble', alg: invertAlg(scramble), grip: settings.frame },
  ], { until: 'f2l', frame: settings.frame, cross: FACE_COLOUR[settings.frame.U] });
  useKeepAwake(connected);

  const sessionAttempts = data.lookahead.filter((a) => a.session === session);
  const sessionDone = sessionAttempts.length >= SESSION_LENGTH;
  const goNext = useCallback(() => {
    if (sessionDone) setSessionOf({ id: newId(), mode });
    setResult(null);
    next();
  }, [next, sessionDone, mode]);
  useSpacebar(goNext, result !== null);

  const setTempo = (value: number) => setDrillSettings({ bpm: clampTempo(value) });
  const controls = mounted && (
    <div data-ui="LookaheadDrill.controls" className="flex w-full flex-wrap items-center justify-center gap-2">
      <Segmented label={t('drills.lookahead.mode')} value={mode} onChange={(value) => setDrillSettings({ lookaheadMode: value })}
        options={[{ value: 'metronome', label: t('drills.lookahead.metronome') }, { value: 'flow', label: t('drills.lookahead.flow') }]} />
      {mode === 'metronome' && (
        <div className="inline-flex items-center gap-1">
          <button type="button" aria-label={t('drills.lookahead.slower')} title={t('drills.lookahead.slower')}
            disabled={bpm <= TEMPO_MIN || timing} onClick={() => setTempo(bpm - TEMPO_STEP)} className={iconButtonClass('ghost', false, 'sm')}>{MINUS}</button>
          <span translate="no" className="min-w-[4.5rem] text-center font-mono text-sm font-semibold tabular-nums">{bpm} BPM</span>
          <button type="button" aria-label={t('drills.lookahead.faster')} title={t('drills.lookahead.faster')}
            disabled={bpm >= TEMPO_MAX || timing} onClick={() => setTempo(bpm + TEMPO_STEP)} className={iconButtonClass('ghost', false, 'sm')}>{PLUS}</button>
        </div>
      )}
      {mode === 'metronome' && isNativeApp() && (
        <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
          <Switch checked={beatHaptic} onChange={(on) => setDrillSettings({ beatHaptic: on })} label={t('drills.lookahead.haptic')} />
          {t('drills.lookahead.haptic')}
        </label>
      )}
    </div>
  );

  // The cube at a stop, worked out as one is pressed.
  const sceneOf = useMemo(() => {
    const record = result?.record;
    return record ? (before: number, stage: DrillPart['stage']) => stopScene(record, result.moves, before, stage) : null;
  }, [result]);

  if (!mounted) return null;

  const guide = mode === 'metronome' ? USE_GUIDES.lookaheadMetronome : USE_GUIDES.lookaheadFlow;
  if (!connected) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <DrillUseGuide guide={guide} />
        <section data-ui="LookaheadDrill.connect" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-4 p-6 text-center`}>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('drills.connect')}</p>
          <CubeConnection />
        </section>
      </div>
    );
  }

  if (result) {
    const nextLabel = t(sessionDone ? 'drills.newSession' : 'trainer.noScramble.next');
    return (
      <div data-ui="LookaheadDrill.result" className="mx-auto w-full max-w-3xl space-y-4">
        <ResultGuide reading={result.reading} held={result.parts && result.held} pressed={result.record !== null && result.reading.stops.length > 0} />
        {strip && (
          <StripPortal primary>
            <button type="button" onClick={goNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
          </StripPortal>
        )}
        <section className={`${CARD} flex flex-col items-center gap-5 p-4 sm:p-6`}>
          <ResultFigures reading={result.reading} />
          <DrillTimeline moves={result.moves} reading={result.reading} parts={result.parts} />
          {result.parts && <DrillMoves parts={result.parts} colours={result.colours} sceneOf={sceneOf} />}
          <Verdict reading={result.reading} onTempo={setTempo} />
          {!strip && (
            <button type="button" onClick={goNext} className={buttonClass('primary')}>
              {nextLabel}
              <kbd className="ml-2 hidden font-mono text-[10px] font-normal opacity-70 sm:inline">Space</kbd>
            </button>
          )}
        </section>
        <Panel title={sessionTitle(t(sessionDone ? 'drills.sessionDone' : 'drills.session'), sessionAttempts)} icon={<Icon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Icon>}
          aside={<span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{Math.min(sessionAttempts.length, SESSION_LENGTH)} / {SESSION_LENGTH}</span>}>
          <div className={`${CARD} p-3 sm:p-4`}>
            <DrillTrend attempts={sessionAttempts} total={SESSION_LENGTH} />
          </div>
        </Panel>
      </div>
    );
  }

  const rerouted = screen?.routeKind === 'reroute';
  const tokens = rerouted ? screen!.tokens : scramble?.split(' ') ?? [];
  const done = !screen ? null : screen.phase === 'ready' || screen.phase === 'running' ? tokens.length : screen.routeKind === null ? null : screen.doneTokens;
  const cubeStatus = scramble ? cubeSolveStatus(screen, cube.state !== null) : null;
  // What to do once ready is the guide band's line.
  const status = cubeStatus ? (cubeStatus === 'solve.cube.syncing' || cubeStatus === 'solve.cube.routing' ? <Loader label={t(cubeStatus)} /> : t(cubeStatus)) : null;
  const shown = cube.state
    ? { state: cube.state, move: screen?.phase === 'scramble' ? screen.nextMove : { frame: settings.frame, alg: '' } }
    : scramble ? { state: scrambleState(scramble, settings.frame), move: { frame: settings.frame, alg: '' } } : null;
  return (
    <SolveFrame
      label={t('drills.lookahead.title')}
      guide={<DrillUseGuide guide={guide} hidden={timing} phase={screen?.phase} />}
      cube={shown && <VirtualCube practice={null} holding={null} guide={shown} still className="h-full w-full" />}
      cubeSize="large"
      className={GUIDED_ROOM}
      head={(
        <ScrambleHead
          toolbar={controls}
          toolbarWidth="panel"
          action={<CubeConnection />}
          scramble={scramble}
          failed={failed}
          tokens={tokens}
          done={done}
          undo={screen?.phase === 'scramble' ? screen.undo : ''}
          rerouted={rerouted}
          status={status}
          lines={3}
          title={t('solve.scramble.section')}
        />
      )}
      tail={mode === 'metronome' && (ready || timing) ? <BeatLights metronome={metronome} /> : timing ? (
        <button type="button" onClick={cubeSolve.restart} className={buttonClass('secondary', 'sm')}>{t('drills.restart')}</button>
      ) : null}
    />
  );

}

/** The session's name, with its tempo for a metronome's (the first attempt's; an attempt at another shows its own under its bar). */
function sessionTitle(name: string, attempts: readonly LookaheadAttempt[]): string {
  const bpm = attempts[0]?.mode === 'metronome' ? attempts[0].bpm : undefined;
  return bpm ? `${name} · ${bpm} BPM` : name;
}

/** Four lights, the beat's own lit as it comes (the first of each four a little larger), so the beat shows without sound. */
function BeatLights({ metronome }: { metronome: { current: Metronome | null } }) {
  const now = useNow(true);
  const beats = metronome.current?.beats ?? [];
  let index = -1;
  for (let i = beats.length - 1; i >= 0; i--) if (beats[i] <= now) { index = i; break; }
  const lit = index >= 0 && now - beats[index] < 140;
  return (
    <div data-ui="LookaheadDrill.beat" aria-hidden className="flex items-center gap-2.5">
      {[0, 1, 2, 3].map((k) => (
        <span key={k} className={`rounded-full transition-colors duration-75 ${k === 0 ? 'size-3.5' : 'size-2.5'} ${lit && index % 4 === k
          ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-zinc-200 dark:bg-zinc-700'}`} />
      ))}
    </div>
  );
}

/**
 * A metronome attempt's on-beat share, the result's main figure, in the big
 * timer's digits as a solve's time is shown (DigitsArea, TimerDigits), named
 * over it small. The face has no %, so it follows in the
 * page's own face, as a unit.
 */
function OnBeatHero({ share }: { share: number }) {
  return (
    <DigitsArea room={false} under={null} over={<span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">On beat</span>}>
      <div data-ui="LookaheadDrill.onBeat" translate="no" className="flex items-baseline">
        <TimerDigits text={String(Math.round(share * 100))} />
        <span className="ml-1.5 text-3xl font-semibold text-zinc-900 sm:text-5xl dark:text-zinc-50">%</span>
      </div>
    </DigitsArea>
  );
}

/** What the result's figures mean, how its moves are written (`held`) and what a stop shows (`pressed`: there is one to press). */
function ResultGuide({ reading, held, pressed }: { reading: LookaheadReading; held: ColourHolding | null; pressed: boolean }) {
  const { t } = useT();
  const metro = 'beats' in reading;
  const params = held ? { bottom: t(COLOUR_LABEL[oppositeColour(held.top)]), front: t(COLOUR_LABEL[held.front]) } : undefined;
  const moves = held ? [['Moves', 'drillGuide.lookahead.moves'] as const, ...(pressed ? [['Stop', 'drillGuide.lookahead.stop'] as const] : [])] : [];
  return metro ? (
    <DrillResultGuide summary={'drillGuide.lookahead.result.metronome'} params={params} rows={[
      ['On beat', 'drillGuide.lookahead.onBeat'], ['Missed', 'drillGuide.lookahead.missed'],
      ['Longest gap', 'drillGuide.lookahead.gap'], ['F2L', 'drillGuide.lookahead.f2l'], ...moves,
    ]} />
  ) : (
    <DrillResultGuide summary={'drillGuide.lookahead.result.flow'} params={params} rows={[
      ['Stops', 'drillGuide.lookahead.stops'], ['Longest gap', 'drillGuide.lookahead.gap'],
      ['F2L', 'drillGuide.lookahead.f2l'], ['TPS', 'drillGuide.tps'], ...moves,
    ]} />
  );
}

function ResultFigures({ reading }: { reading: LookaheadReading }) {
  const metro = 'beats' in reading ? reading as MetronomeReading : null;
  return (
    <>
    {metro && <OnBeatHero share={metro.onBeatShare} />}
    <Figures fill className="w-full max-w-xl">
      {metro && <Figure label="Missed" value={metro.missedCount} />}
      {!metro && <Figure label="Stops" value={reading.stops.length} />}
      <Figure label="Longest gap" value={formatSolveTime(reading.longestGapMs)} />
      <Figure label="F2L" value={formatSolveTime(reading.ms)} />
      {!metro && <Figure label="TPS" value={formatTps(reading.tps)} />}
    </Figures>
    </>
  );
}

/** What the attempt says to do next: with a metronome, pass at 90 % on the beat and none missed, then 5 BPM faster. */
function Verdict({ reading, onTempo }: { reading: LookaheadReading; onTempo: (bpm: number) => void }) {
  const { t } = useT();
  const metro = 'beats' in reading ? reading as MetronomeReading : null;
  const tone = (good: boolean) => (good ? 'text-emerald-700 dark:text-emerald-300' : 'text-zinc-600 dark:text-zinc-300');
  if (metro) {
    const up = clampTempo(metro.bpm + TEMPO_STEP);
    return (
      <div data-ui="LookaheadDrill.verdict" className="flex flex-col items-center gap-2 text-center">
        <p className={`text-sm font-medium ${tone(metro.passed)}`}>
          {metro.passed ? t('drills.lookahead.passed', { bpm: up }) : t('drills.lookahead.notPassed', { share: Math.round(PASS_ON_BEAT * 100) })}
        </p>
        {metro.passed && up !== metro.bpm && (
          <button type="button" onClick={() => onTempo(up)} className={buttonClass('secondary', 'sm')}>{t('drills.lookahead.useTempo', { bpm: up })}</button>
        )}
      </div>
    );
  }
  const clean = reading.stops.length === 0;
  return <p data-ui="LookaheadDrill.verdict" className={`text-center text-sm font-medium ${tone(clean)}`}>{t(clean ? 'drills.lookahead.clean' : 'drills.lookahead.stopped')}</p>;
}
