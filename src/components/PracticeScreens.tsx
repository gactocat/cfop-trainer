'use client';

import Link from '@/components/LocaleLink';
import { usePathname } from '@/hooks/useAppNavigation';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useAutoNext } from '@/hooks/useAutoNext';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import type { useHoldTimer } from '@/hooks/useHoldTimer';
import { useMounted } from '@/hooks/useMounted';
import { useWarmCube } from '@/hooks/useWarmCube';
import type { NoScrambleView } from '@/hooks/useNoScrambleTrainer';
import { useF2LSlot, usePracticeHolding, usePracticeSettings } from '@/hooks/usePracticeSettings';
import { useCubeLinkUp, useSmartCube } from '@/hooks/useSmartCube';
import type { SmartTrainerView } from '@/hooks/useSmartCubeTrainer';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import type { HelpId } from '@/i18n/help';
import { track } from '@/lib/analytics';
import { labelSort } from '@/lib/case-labels';
import { cubeKind } from '@/lib/smart-cube-store';
import { aufStartOf } from '@/lib/auf-start';
import { autoNextOf } from '@/lib/practice-settings-store';
import { registerNoteContext } from '@/lib/dev-mode/diagnostics';
import { pressMoment, toneOf } from '@/lib/hold-timer';
import { onlyStops, pressesSettle } from '@/lib/stop-press';
import type { CaseTimes, PracticeResult } from '@/lib/practice-log';
import { summarizeSession } from '@/lib/session-stats';
import { pbLabel } from '@/lib/personal-best';
import { usePbHaptic } from '@/hooks/usePersonalBest';
import { useReviewRequest } from '@/hooks/useReviewRequest';
import { isCubeFlavor, type TrainerFlavor } from '@/lib/practice-mode';
import { practicePageOf, practiceSessionPath } from '@/lib/practice-pages';
import { practiceScreenOf, type TrainerState } from '@/lib/practice-screen';
import { displayRotation, holdingFrame, type CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { setTimerFocus } from '@/lib/timer-focus';
import { pressStops } from '@/lib/solve/solve-screen';
import { Figure, Figures } from './Figure';
import { useUpLink } from './AppHeader';
import { HeaderPageLink } from './HeaderPageLink';
import { PractisedLabel } from './CaseLabelMarks';
import { InfoTip } from './InfoTip';
import { PracticeResultView } from './PracticeResult';
import { LaterPanel, NextAttempt, PracticeSample, type PracticeStats } from './PracticeSamples';
import { PracticeShareButton } from './SolveShare';
import { TimerSampleSwitch } from './TimerSamples';
import { useScreenHidden } from './KeptScreen';
import { PracticeSettingsButton, type PracticeScope } from './PracticeSettings';
import { SessionStats } from './SessionStats';
import { setupStatusKey } from './SmartCubeSetupGuide';
import { SolveScale } from './SolveScale';
import { DigitsArea, ScrambleHead, SolveFrame, useNow } from './SolveScreens';
import { CubeConnection } from './SolveToolbar';
import { TimerDigits } from './TimerDigits';
import { buttonClass, Icon, iconButtonClass, KeyHint, NextIcon, primaryIconButtonClass, ReplayIcon } from './ui';
import { StripPortal, useSideStrip } from './SideStrip';
import { VirtualCube } from './VirtualCube';


/** The practice's (i): with or without setup, a smart cube, one case or the selection. */
function hintOf(practice: TrainerPractice, flavor: TrainerFlavor, scope: PracticeScope): HelpId {
  if (flavor === 'no-scramble') return 'practice.screen.cube';
  if (flavor === 'inverse' || flavor === 'smart-setup') return practice === 'f2l' ? 'practice.screen.setupF2l' : 'practice.screen.setup';
  return scope === 'case' ? 'practice.screen.case' : 'practice.screen.random';
}

function SessionIcon() {
  return <Icon><path d="M3 3v18h18" /><path d="M8 17v-5M13 17V8M18 17v-8" /></Icon>;
}

/** The recognition counting up from `since` (performance.now()), until the first turn. */
function RecognitionCount({ since }: { since: number }) {
  const { t } = useT();
  const now = useNow(true);
  return (
    <div aria-live="off">
      <Figures>
        <Figure label={t('trainer.cube.recognition')} value={formatSolveTime(Math.max(0, now - since), { recog: true })} />
      </Figures>
    </div>
  );
}

/** The case screen's controls: the smart cube (connect, or its battery) and the practice's settings. */
function PracticeToolbar({ practice, scope }: { practice: TrainerPractice; scope: PracticeScope }) {
  return (
    <div data-ui="PracticeToolbar" className="flex shrink-0 flex-wrap items-center justify-end gap-pair">
      <span className="mr-pair"><CubeConnection /></span>
      <PracticeSettingsButton practice={practice} scope={scope} className={iconButtonClass()} />
    </div>
  );
}

/**
 * What the result offers under its figures: the same case again or Next
 * (Space); under them, in the line kept there, the algorithm's best and
 * ao5 (case practice) (Share is at the top right, ResultCorner). Case
 * practice has only its one case,
 * so Next is the same case again and is the only button, named Retry.
 * With a cube and "Next case by itself", Next comes on its own after the
 * wait (useAutoNext), a thin line filling along its bottom edge meanwhile.
 */
function ResultActions({ caseStats, single, autoNext, onRetry, onNext }: {
  caseStats?: string;
  single: boolean;
  autoNext: { seconds: number | null; armed: boolean; paused: boolean };
  onRetry: () => void;
  onNext: () => void;
}) {
  const { t } = useT();
  const bar = useRef<HTMLSpanElement>(null);
  const waiting = useAutoNext({ ...autoNext, onNext, bar });
  // iPhone Duo's side strip: Next (Retry with one case), the result's primary
  // button, at its foot as an icon, its auto-next line along its foot as here.
  const strip = useSideStrip();
  const nextLabel = t(single ? 'solve.result.retry' : 'trainer.noScramble.next');
  const autoLine = waiting && (
    <span aria-hidden data-ui="PracticeResult.autoNext" className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-emerald-900/25 dark:bg-emerald-950/40">
      <span ref={bar} className="block h-full origin-left bg-white/85" style={{ transform: 'scaleX(0)' }} />
    </span>
  );
  return (
    <div data-ui="PracticeResult.actions" className="flex flex-col items-center gap-part">
      <div className="flex items-center gap-item">
        {!single && <button type="button" onClick={onRetry} className={buttonClass('secondary')}>{t('solve.result.retry')}</button>}
        {strip ? (
          <StripPortal primary>
            <button type="button" onClick={onNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}>
              {single ? <ReplayIcon /> : <NextIcon />}
              {autoLine}
            </button>
          </StripPortal>
        ) : (
          <button type="button" onClick={onNext} className={`${buttonClass('primary')} overflow-hidden`}>
            {nextLabel}
            <KeyHint>Space</KeyHint>
            {autoLine}
          </button>
        )}
      </div>
      <div className="flex h-7 items-center gap-part text-read" aria-live="polite">
        {caseStats && <span className="font-mono text-note text-faint">{caseStats}</span>}
      </div>
    </div>
  );
}

/**
 * Share at the result's top right, as a solve's result and page have it: it
 * acts on the attempt, not on the algorithm in the panel under it. Nothing
 * else is offered there; a time is deleted from its own page (the case's times).
 */
function ResultCorner({ result, practice, holding, pb }: {
  result: PracticeResult;
  practice: TrainerPractice;
  holding: CubeHolding;
  pb: string | null;
}) {
  return (
    <div data-ui="PracticeResult.corner" className="flex items-center">
      <PracticeShareButton result={result} practice={practice} holding={holding} from="result" pb={pb} />
    </div>
  );
}

/** The end of "each selected case once": the round's figures, then another round or back to the list. The frame's label names the round's end; nothing on screen repeats it. */
function RoundDone({ results, listHref, onRestart }: {
  results: readonly PracticeResult[];
  listHref: string;
  onRestart: () => void;
}) {
  const { t } = useT();
  const up = useUpLink(listHref);
  const strip = useSideStrip();
  return (
    <div data-ui="RoundDone" className="flex w-full flex-col items-center gap-area py-area text-center">
      <SessionStats results={results} heading={false} />
      <div className="flex items-center gap-item">
        <Link href={listHref} onClick={up} className={buttonClass('secondary')}>{t('practice.round.toList')}</Link>
        {/* Focused, so Space or Enter deals the next round; at the side strip's foot as an icon when there is one. */}
        {strip ? (
          <StripPortal primary>
            <button type="button" autoFocus onClick={onRestart} aria-label={t('practice.round.again')} title={t('practice.round.again')} className={primaryIconButtonClass()}><ReplayIcon /></button>
          </StripPortal>
        ) : <button type="button" autoFocus onClick={onRestart} className={buttonClass('primary')}>{t('practice.round.again')}</button>}
      </div>
    </div>
  );
}

export interface PracticeScreensProps {
  practice: TrainerPractice;
  scope: PracticeScope;
  flavor: TrainerFlavor;
  state: TrainerState;
  hold: ReturnType<typeof useHoldTimer>;
  /** Seconds of the attempt, as the trainer times it. */
  elapsed: number;
  /** The setup to make on the cube (with setup); null without one or before a case is drawn. */
  setup: string | null;
  /**
   * The moves that make the case on a solved cube (the algorithm's inverse,
   * with the practice's AUF), for the case shown without a setup or cube;
   * null before a case is drawn.
   */
  caseSetup: string | null;
  /** No setup with a cube: the case on the virtual cube. */
  virtual: NoScrambleView | null;
  /** With setup and a cube: the setup guided on the cube. */
  guided: SmartTrainerView | null;
  results: readonly PracticeResult[];
  /** Case practice: the algorithm's best and ao5, under the result's time. */
  caseStats?: string;
  /** The same as numbers, for the samples' figures. */
  caseTimes?: CaseTimes;
  /** Which case of a round is on screen, e.g. 3/21. */
  progress?: string;
  /** Recognition is timed apart from the solve (only ever with a cube, see timesRecognition). */
  recognition: boolean;
  /** Random practice deals only some of the cases, by a label or selected without one. */
  some: boolean;
  /** Random practice with no case ticked: why nothing comes up. */
  empty?: ReactNode;
  /** "Each selected case once" is done. */
  roundDone?: { total: number; results: readonly PracticeResult[]; listHref: string; onRestart: () => void } | null;
  onNext: () => void;
  onRetry: () => void;
  onStopByHand: (at: number) => void;
  onReset: () => void;
  /** The case on screen and how it was drawn, for a developer note (diagnostics.ts). */
  describeCase?: () => Record<string, unknown> | null;
}

// A practice's three screens, built from the solve's (SolveScreens), so
// practice looks and moves like a solve:
//
// - Case: the setup to make (with setup), the case's cube in the large
//   place, the smart cube and the gear for the settings. With setup the
//   cube shows the case to make (with a smart cube, the cube as it is,
//   turning the next move); without setup, on the virtual cube with a
//   smart cube. Without either, the case screen is the timer at 0.00, the
//   case below it from the start, in the large place as with a setup (the
//   same size in the same place while it runs). With a cube and recognition
//   timed, it counts under the cube once the case is ready.
// - Timer: the digits (red, then green while a press is held, as on the
//   solve), with a cube the cube as it was on the case screen (same size,
//   same place; the recognition under the digits when it is timed);
//   without a setup or cube, the case to solve below them.
// - Result: see PracticeResultHead.
//
// The session's figures are a page under the practice (an icon in the
// header, beside the (i)), the practice kept as it is behind it (KeptScreen).
//
// On a large window a practice grows as a solve does (SolveScale).
export function PracticeScreens(props: PracticeScreensProps) {
  return <SolveScale value><PracticeScreensIn {...props} /></SolveScale>;
}

function PracticeScreensIn(props: PracticeScreensProps) {
  const {
    practice, scope, flavor, state, hold, elapsed, setup, caseSetup, virtual, guided, results,
    caseStats, caseTimes, progress, some, recognition, empty, roundDone, onNext, onRetry, onStopByHand, onReset,
  } = props;
  const { t } = useT();
  const mounted = useMounted();
  const sample = useTimerSample();
  const strip = useSideStrip();
  const holding = usePracticeHolding(practice);
  // An F2L slot at the back or left: its faces are floated whole beside the cube.
  const slotPlace = useF2LSlot().slot.place;
  const wholeSides = practice === 'f2l' && slotPlace !== 'FR';
  const smartCube = useSmartCube();
  const cubeState = smartCube.state;
  const connected = smartCube.status === 'connected';
  const linkUp = useCubeLinkUp();
  const withCube = isCubeFlavor(flavor);
  // The cube times its attempt: a press stops it only while its link is down or gone.
  const pressStopsCube = withCube && pressStops('cube', linkUp);
  const screen = practiceScreenOf({ state, hold: hold.phase });
  // The latest attempt beat every earlier time of its algorithm: PB on its result, with a success tap in the app once.
  const latestPb = screen === 'result' && results[0]?.pb ? pbLabel(['single']) : null;
  usePbHaptic(results[0] ? `${results[0].at}:${results[0].key}` : null, latestPb !== null);
  // In the iOS app, a PB may ask for an App Store review (lib/review-store.ts).
  useReviewRequest(screen === 'result' && results[0] ? `practice:${results[0].at}:${results[0].key}` : null, latestPb !== null, false);
  const hidden = useScreenHidden();
  // The case's 3D cube: its code loads as the screen comes (none with no case to practise).
  useWarmCube(!hidden && !empty);

  // A developer note written on this screen says what it was showing.
  const noteContext = useRef<() => unknown>(() => null);
  useEffect(() => {
    noteContext.current = () => ({
      practice, scope, flavor, state, screen, hold: hold.phase, hidden, holding,
      setup, case: props.describeCase?.() ?? null,
      virtual: virtual && {
        phase: virtual.phase, holding: virtual.holding, setupAlg: virtual.setupAlg,
        moves: virtual.moves.slice(-20), moveCount: virtual.moves.length, resetKey: virtual.resetKey,
      },
      guided: guided && { phase: guided.phase, doneTokens: guided.doneTokens, tokens: guided.plan.tokens.length },
    });
  });
  useEffect(() => registerNoteContext('practice', () => noteContext.current()), []);

  // Analytics: the first attempt of the practice as it runs (again when the
  // way it runs changes), and each solve recorded.
  const { settings } = usePracticeSettings();
  const auf = aufStartOf(settings);
  // The result's wait before the next case by itself (only with a cube).
  const autoNext = autoNextOf(settings);
  // Which kind of label a random practice draws from, never an own one's name.
  const { chosen } = useCaseLabels(practice);
  const label = scope === 'random' && chosen ? labelSort(chosen) : null;
  const startedAs = useRef<string | null>(null);
  useEffect(() => {
    if (state !== 'running') return;
    const autoNextSent = withCube ? autoNext : null;
    const as = `${flavor}:${auf}:${autoNextSent}:${label}`;
    if (startedAs.current === as) return;
    startedAs.current = as;
    track('practice_started', { practice, scope, setup: flavor === 'inverse' || flavor === 'smart-setup', smart_cube: withCube, auf, auto_next: autoNextSent, label });
  }, [state, flavor, auf, autoNext, practice, scope, withCube, label]);
  const latestKey = results[0]?.key ?? null;
  const reportedKey = useRef(latestKey);
  useEffect(() => {
    if (latestKey === null || latestKey === reportedKey.current) return;
    reportedKey.current = latestKey;
    track('practice_attempt', { practice, scope, smart_cube: withCube, recognition: results[0]?.recognitionMs != null, label, ...cubeKind(withCube) });
  }, [latestKey, results, practice, scope, withCube, label]);

  // The timer screen has the page to itself but the header's back and
  // title: the rest steps aside (after the hold timer's own effect, so this one has the last word).
  useEffect(() => { setTimerFocus(screen === 'timer' && !hidden); }, [screen, hold.phase, hidden]);
  useEffect(() => () => setTimerFocus(false), []);

  // The samples' figures: the case's own times, or the session's.
  const stats = useMemo<PracticeStats>(() => {
    if (scope === 'case') return { kind: 'ao5', average: caseTimes?.ao5 ?? null, best: caseTimes?.best ?? null, count: caseTimes?.count ?? 0 };
    const { meanSeconds, count } = summarizeSession(results);
    return { kind: 'mean', average: meanSeconds, best: count > 0 ? Math.min(...results.map((result) => result.seconds)) : null, count };
  }, [scope, caseTimes, results]);
  // Theirs: the result's buttons come under the finger that stopped the time.
  const ran = useRef(false);
  useLayoutEffect(() => {
    if (ran.current && state === 'stopped' && sample !== 'today') pressesSettle();
    ran.current = state === 'running';
  }, [state, sample]);

  // The session's page, under this one (the algorithm practised goes with it in the query).
  const page = practicePageOf(usePathname() ?? '');
  const header = !hidden && page && (
    <HeaderPageLink
      label={t('trainer.noScramble.session')}
      icon={<SessionIcon />}
      href={`${practiceSessionPath(page)}${mounted ? window.location.search : ''}`}
      // Only once the session has a solve to show.
      show={results.length > 0}
      lead={<InfoTip help={hintOf(practice, flavor, scope)} className="shrink-0" />}
      action={<TimerSampleSwitch />}
    />
  );

  if (roundDone) {
    return (
      <>
        {header}
        <SolveFrame label={t('practice.round.done', { total: roundDone.total })} cube={null} cubeSize="hidden"
          head={<RoundDone {...roundDone} />} />
      </>
    );
  }

  const toolbar = mounted && <PracticeToolbar practice={practice} scope={scope} />;
  // The other end of the controls' row: where a round is, as wide from its
  // first case to its last, and what a random practice deals from.
  const lead = (
    <div className="flex h-8 min-w-0 items-center gap-item">
      {progress && <span className="shrink-0 text-read font-medium tabular-nums text-faint" style={{ minWidth: `${(progress.length - progress.indexOf('/') - 1) * 2 + 0.5}ch` }}>{progress}</span>}
      {mounted && scope === 'random' && <PractisedLabel practice={practice} some={some} />}
    </div>
  );
  if (empty) {
    return (
      <>
        {header}
        <SolveFrame label={t('practice.screen.case')} cube={null} cubeSize="hidden"
          head={<ScrambleHead toolbar={toolbar} lead={lead} scramble={undefined} tokens={[]} done={null} />}
          tail={<div className="py-group text-center">{empty}</div>} />
      </>
    );
  }

  // One cube for the case and timer screens, kept mounted (one WebGL
  // context) from the case to its result; a new one with each flavor and
  // holding (a sticker newly shown by the mask would keep cubing.js's colour).
  const done = guided ? guided.plan.tokens.slice(0, guided.doneTokens).join(' ') : '';
  const cube = flavor === 'no-scramble' ? virtual && (
    <VirtualCube key={`${flavor}:${virtual.holding}:${wholeSides}`} wholeSides={wholeSides} practice={virtual.practice} holding={virtual.holding} setupAlg={virtual.setupAlg}
      moves={virtual.moves} resetKey={virtual.resetKey} className="h-full w-full" />
  ) : flavor === 'smart-setup' ? guided && (
    <VirtualCube
      key={`${flavor}:${holding}:${wholeSides}`}
      wholeSides={wholeSides}
      practice={practice}
      holding={holding}
      setupAlg={`${displayRotation(holding)} ${done}`.trim()}
      moves={guided.moves}
      resetKey={0}
      guide={cubeState && (guided.phase === 'setup' || guided.phase === 'need-base')
        ? { state: cubeState, move: guided.phase === 'setup' ? guided.nextMove : { frame: holdingFrame(holding), alg: '' } }
        : null}
      className="h-full w-full"
    />
  ) : flavor === 'inverse' ? setup !== null && (
    // The case the setup makes, held as the smart cube would be.
    <VirtualCube key={`${flavor}:${holding}:${wholeSides}`} wholeSides={wholeSides} practice={practice} holding={holding} setupAlg={`${displayRotation(holding)} ${setup}`.trim()} still className="h-full w-full" />
    // Without either, the case itself, there before the timer starts: the
    // same 3D cube, held the same way, as with a setup or a smart cube.
  ) : caseSetup !== null && (
    <VirtualCube key={`${flavor}:${holding}:${wholeSides}`} wholeSides={wholeSides} practice={practice} holding={holding} setupAlg={`${displayRotation(holding)} ${caseSetup}`.trim()} still className="h-full w-full" />
  );

  // The samples of this branch: one frame from the case to its result (PracticeSamples.tsx).
  if (sample !== 'today' && mounted) {
    const shown = screen === 'result' ? results[0] ?? null : null;
    const id = `${flavor}:${holding}:${wholeSides}`;
    const of = flavor === 'no-scramble' ? virtual && { id: `${flavor}:${virtual.holding}:${wholeSides}`, wholeSides, practice: virtual.practice, holding: virtual.holding, setupAlg: virtual.setupAlg, moves: virtual.moves, resetKey: virtual.resetKey }
      : flavor === 'smart-setup' ? guided && { id, wholeSides, practice, holding, setupAlg: `${displayRotation(holding)} ${done}`.trim(), moves: guided.moves }
        : (setup ?? caseSetup) !== null && { id, wholeSides, practice, holding, setupAlg: `${displayRotation(holding)} ${setup ?? caseSetup}`.trim(), still: true };
    const steps = flavor === 'inverse' ? setup : flavor === 'smart-setup' ? guided?.plan.tokens.join(' ') ?? setup : undefined;
    const statusKey = flavor === 'smart-setup' && guided ? setupStatusKey(guided, practice) : null;
    const ready = withCube ? (flavor === 'no-scramble' ? virtual !== null : guided?.phase === 'ready') : !!of;
    const recognitionMs = (flavor === 'no-scramble' ? virtual : guided)?.recognitionMs ?? null;
    const shownAt = flavor === 'no-scramble' ? virtual?.shownAt ?? null : guided?.phase === 'ready' ? guided.readySince : null;
    const running = state === 'running';
    const nextLabel = t(scope === 'case' ? 'solve.result.retry' : 'trainer.noScramble.next');
    // Where a round is and what it deals from, in the panel's last line.
    const foot = <div className="mt-pair flex h-5 items-center justify-center">{lead}</div>;
    const autoNextIs = { seconds: withCube ? autoNext : null, armed: connected, paused: hidden };
    return (
      <>
        {header}
        {strip && shown && (
          <StripPortal primary>
            <button type="button" onClick={onNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}>{scope === 'case' ? <ReplayIcon /> : <NextIcon />}</button>
          </StripPortal>
        )}
        <PracticeSample
          way={sample}
          practice={practice}
          holding={holding}
          by={withCube ? 'cube' : 'hand'}
          label={t(shown ? 'practice.screen.result' : running && (!withCube || pressStopsCube) ? 'trainer.tapToStopAria' : withCube ? 'practice.screen.case' : 'trainer.hold.aria')}
          of={of || null}
          guide={flavor === 'smart-setup' && guided && cubeState && (guided.phase === 'setup' || guided.phase === 'need-base')
            ? { state: cubeState, move: guided.phase === 'setup' ? guided.nextMove : { frame: holdingFrame(holding), alg: '' } } : null}
          head={steps === undefined ? <LaterPanel action={toolbar} foot={foot} /> : (
            <ScrambleHead action={toolbar} scramble={steps} tokens={guided ? guided.plan.tokens : steps?.split(' ') ?? []} done={flavor === 'smart-setup' && guided ? guided.doneTokens : null}
              undo={flavor === 'smart-setup' && guided?.phase === 'setup' ? guided.undo : ''} foot={foot} title={t('practice.setup.section')} />
          )}
          ready={ready}
          running={running}
          elapsed={elapsed}
          hold={withCube ? 'idle' : hold.phase}
          onPress={withCube || !ready || running ? undefined : hold.pressProps.onPointerDown}
          onStop={running && pressStopsCube ? (event) => { onlyStops(event.nativeEvent); onStopByHand(pressMoment(event.nativeEvent)); } : undefined}
          recognition={recognition && !shown ? { since: running ? null : shownAt, ms: running ? recognitionMs : null } : null}
          row={running ? flavor === 'no-scramble' && <button type="button" onClick={onReset} className={buttonClass('secondary')}>{t('trainer.noScramble.reset')}</button>
            : statusKey && <p className="text-center text-read text-secondary">{t(statusKey)}</p>}
          stats={stats}
          result={shown && {
            result: shown,
            pb: latestPb !== null,
            again: scope === 'random' && <button type="button" onClick={onRetry} className={buttonClass('secondary')}>{t('solve.result.retry')}</button>,
            corner: <ResultCorner result={shown} practice={practice} holding={holding} pb={latestPb} />,
            actions: !strip && <NextAttempt label={nextLabel} autoNext={autoNextIs} onNext={onNext} />,
          }}
        />
      </>
    );
  }

  if (screen === 'result') {
    const actions = (
      <ResultActions caseStats={caseStats} single={scope === 'case'}
        autoNext={{ seconds: withCube ? autoNext : null, armed: mounted && connected, paused: hidden }}
        onRetry={onRetry} onNext={onNext} />
    );
    return (
      <>
        {header}
        {/* The case's cube stays mounted behind it, out of sight, for the next attempt. */}
        <SolveFrame label={t('practice.screen.result')} className="wide:max-w-6xl" cube={cube} cubeSize="hidden"
          head={results[0] ? <PracticeResultView practice={practice} holding={holding} result={results[0]} actions={actions} pb={latestPb !== null}
            corner={<ResultCorner result={results[0]} practice={practice} holding={holding} pb={latestPb} />} />
            : <div className="flex w-full flex-col items-center gap-area"><DigitsArea under={null}><TimerDigits ms={elapsed * 1000} /></DigitsArea>{actions}</div>} />
      </>
    );
  }

  // Without a cube or setup, the case screen is the timer at 0.00 (in the
  // place it runs in and the result shows the time in), the case below it
  // from the start: a press held turns it red, then green, and
  // letting go starts it. The case screen's controls sit over the top,
  // out of sight while the timer is held or runs, so nothing moves.
  if (flavor === 'standard') {
    return (
      <>
        {header}
        <SolveFrame
          label={state === 'running' ? t('trainer.tapToStopAria') : t('trainer.hold.aria')}
          onPress={mounted ? hold.pressProps.onPointerDown : undefined}
          pressNear
          cube={cube}
          // Where a setup's case screen has its cube, as large.
          cubeSize="large"
          head={(
            <>
              {/* On a large window, where the frame is the window, at the top of the set, as wide as the set. */}
              <div className={`absolute inset-x-3 top-3 sm:inset-x-4 sm:top-4 stack:top-[var(--solve-top-in)] ${screen === 'timer' ? 'invisible' : ''}`}>
                <ScrambleHead toolbar={toolbar} toolbarWidth={cube ? 'caseLook' : 'digits'} lead={lead} scramble={undefined} tokens={[]} done={null} />
              </div>
              <DigitsArea under={null}>
                <TimerDigits ms={state === 'running' ? elapsed * 1000 : 0} tone={toneOf(hold.phase)} />
              </DigitsArea>
            </>
          )}
        />
      </>
    );
  }

  if (screen === 'timer') {
    const recognitionMs = recognition ? (flavor === 'no-scramble' ? virtual : guided)?.recognitionMs ?? null : null;
    return (
      <>
        {header}
        <SolveFrame
          label={state === 'running' && (!withCube || pressStopsCube) ? t('trainer.tapToStopAria') : t('trainer.hold.aria')}
          // With a cube, the cube stops the solve (a press only once it has
          // dropped); without one, the press held starts it and a press
          // anywhere stops it (useHoldTimer).
          onPress={withCube ? (state === 'running' && pressStopsCube ? (event) => { onlyStops(event.nativeEvent); onStopByHand(pressMoment(event.nativeEvent)); } : undefined) : hold.pressProps.onPointerDown}
          pressNear={!withCube}
          // The cube stays as on the case screen: with a setup, the case it makes,
          // the same size in the same place (only the setup steps aside).
          cube={cube}
          cubeSize={withCube || flavor === 'inverse' ? 'large' : 'hidden'}
          // Without a cube, the zoom of the case screen before it, so nothing changes size as the timer starts.
          fit="set"
          head={(
            <DigitsArea under={withCube && recognitionMs !== null && (
              <span className="font-mono tabular-nums text-faint">{t('trainer.cube.recognition')} {formatSolveTime(recognitionMs, { recog: true })}</span>
            )}>
              <TimerDigits ms={state === 'running' ? elapsed * 1000 : 0} tone={withCube ? 'plain' : toneOf(hold.phase)} />
            </DigitsArea>
          )}
          tail={flavor === 'no-scramble' && state === 'running' && (
            <button type="button" onClick={onReset} className={buttonClass('secondary')}>{t('trainer.noScramble.reset')}</button>
          )}
        />
      </>
    );
  }

  // The case screen: without a cube, a press near the setup or the cube holds for the timer.
  const scramble = flavor === 'inverse' ? setup ?? null
    : flavor === 'smart-setup' ? (guided ? guided.plan.tokens.join(' ') : setup ?? null)
      : undefined;
  const setupStatus = flavor === 'smart-setup' && guided ? setupStatusKey(guided, practice) : null;
  const ready = !recognition ? null
    : flavor === 'no-scramble' ? virtual?.shownAt ?? null
      : flavor === 'smart-setup' && guided?.phase === 'ready' ? guided.readySince : null;
  return (
    <>
      {header}
      <SolveFrame
        label={t('practice.screen.case')}
        onPress={withCube || !mounted ? undefined : hold.pressProps.onPointerDown}
        pressNear
        cube={cube}
        cubeSize="large"
        // Shaped as the standard screen's head (its controls in a box first),
        // so the controls and a dialog open from them stay as they are when a
        // setting (the mode, a cube connecting) switches between the two.
        head={(
          <>
            <div className="contents">
              <ScrambleHead
                toolbar={toolbar}
                // Without a setup (on the virtual cube), as wide as the cube under it.
                toolbarWidth={scramble === undefined ? 'cube' : 'panel'}
                lead={lead}
                scramble={scramble}
                tokens={guided ? guided.plan.tokens : scramble?.split(' ') ?? []}
                done={flavor === 'smart-setup' && guided ? guided.doneTokens : null}
                undo={flavor === 'smart-setup' && guided?.phase === 'setup' ? guided.undo : ''}
                status={setupStatus && t(setupStatus)}
                title={t('practice.setup.section')}
              />
            </div>
          </>
        )}
        // Its place is kept from the start, so the cube does not move when the count comes.
        tail={<div className="flex h-12 items-center">{ready !== null && <RecognitionCount key={ready} since={ready} />}</div>}
      />
    </>
  );
}
