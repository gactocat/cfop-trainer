'use client';

import Link from '@/components/LocaleLink';
import { usePathname } from '@/hooks/useAppNavigation';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import type { useHoldTimer } from '@/hooks/useHoldTimer';
import { useMounted } from '@/hooks/useMounted';
import { useWarmCube } from '@/hooks/useWarmCube';
import type { NoScrambleView } from '@/hooks/useNoScrambleTrainer';
import { useF2LSlot, usePracticeHolding, usePracticeSettings } from '@/hooks/usePracticeSettings';
import { useCubeLinkUp, useSmartCube } from '@/hooks/useSmartCube';
import type { SmartTrainerView } from '@/hooks/useSmartCubeTrainer';
import { useT } from '@/hooks/useT';
import type { HelpId } from '@/i18n/help';
import { track } from '@/lib/analytics';
import { labelSort } from '@/lib/case-labels';
import { cubeKind } from '@/lib/smart-cube-store';
import { aufStartOf } from '@/lib/auf-start';
import { autoNextOf } from '@/lib/practice-settings-store';
import { registerNoteContext } from '@/lib/dev-mode/diagnostics';
import { pressMoment } from '@/lib/hold-timer';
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
import { setTimerFocus } from '@/lib/timer-focus';
import { pressStops } from '@/lib/solve/solve-screen';
import { useUpLink } from './AppHeader';
import { HeaderPageLink } from './HeaderPageLink';
import { PractisedLabel } from './CaseLabelMarks';
import { InfoTip } from './InfoTip';
import { LaterPanel, NextAttempt, PracticeTimer, type PracticeStats } from './PracticeTimer';
import { PracticeShareButton } from './SolveShare';
import { useScreenHidden } from './KeptScreen';
import { PracticeSettingsButton, type PracticeScope } from './PracticeSettings';
import { SessionStats } from './SessionStats';
import { setupStatusKey } from './SmartCubeSetupGuide';
import { SolveScale } from './SolveScale';
import { ScrambleHead, SolveFrame } from './SolveScreens';
import { CubeConnection } from './SolveToolbar';
import { buttonClass, Icon, iconButtonClass, NextIcon, primaryIconButtonClass, ReplayIcon } from './ui';
import { StripPortal, useSideStrip } from './SideStrip';


/** The practice's (i): with or without setup, a smart cube, one case or the selection. */
function hintOf(practice: TrainerPractice, flavor: TrainerFlavor, scope: PracticeScope): HelpId {
  if (flavor === 'no-scramble') return 'practice.screen.cube';
  if (flavor === 'inverse' || flavor === 'smart-setup') return practice === 'f2l' ? 'practice.screen.setupF2l' : 'practice.screen.setup';
  return scope === 'case' ? 'practice.screen.case' : 'practice.screen.random';
}

function SessionIcon() {
  return <Icon><path d="M3 3v18h18" /><path d="M8 17v-5M13 17V8M18 17v-8" /></Icon>;
}

/** The panel's controls: the smart cube (connect, or its battery) and the practice's settings. */
function PracticeToolbar({ practice, scope }: { practice: TrainerPractice; scope: PracticeScope }) {
  return (
    <div data-ui="PracticeToolbar" className="flex shrink-0 flex-wrap items-center justify-end gap-pair">
      <span className="mr-pair"><CubeConnection /></span>
      <PracticeSettingsButton practice={practice} scope={scope} className={iconButtonClass()} />
    </div>
  );
}

/**
 * Share on the result's last row, as a solve's result has it: it acts on the
 * attempt, not on the algorithm in the panel. Nothing else is offered there; a time is deleted from its own page (the case's times).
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
  /** Case practice: the algorithm's ao5, under the result's time and as the ring's lap. */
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

// A practice in the solve's frame (PracticeTimer.tsx), so it looks and moves
// like a solve; the panel, the case's cube and the button stay where they are:
//
// - Waiting: the setup to make in the panel (with setup), else what will be
//   in it, with the smart cube and the gear for the settings; the case's cube.
//   With setup the cube shows the case to make (with a smart cube, the cube
//   as it is, turning the next move); without setup the case itself, on the
//   virtual cube with a smart cube. With a cube and recognition timed, it
//   counts in the ring once the case is ready.
// - Timing: the digits in the ring (red, then green while a press is held, as
//   on the solve), with a cube the recognition over them when it is timed.
// - Result: the case and its algorithm in the panel, the time and its
//   figures in the button's room, its replay with them.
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
    caseTimes, progress, some, recognition, empty, roundDone, onNext, onRetry, onStopByHand, onReset,
  } = props;
  const { t } = useT();
  const mounted = useMounted();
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

  // The average under the time and round the ring: the case's own times, or the session's.
  const stats = useMemo<PracticeStats>(() => {
    if (scope === 'case') return { kind: 'ao5', average: caseTimes?.ao5 ?? null };
    const { meanSeconds, count } = summarizeSession(results);
    return { kind: 'mean', average: count > 1 ? meanSeconds : null };
  }, [scope, caseTimes, results]);
  // The result's buttons come under the finger that stopped the time.
  const ran = useRef(false);
  useLayoutEffect(() => {
    if (ran.current && state === 'stopped') pressesSettle();
    ran.current = state === 'running';
  }, [state]);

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

  // One cube from the case to its result (one WebGL context); a new one with
  // each flavor and holding (a sticker newly shown by the mask would keep cubing.js's colour).
  const done = guided ? guided.plan.tokens.slice(0, guided.doneTokens).join(' ') : '';
  const shown = screen === 'result' ? results[0] ?? null : null;
  const id = `${flavor}:${holding}:${wholeSides}`;
  const of = flavor === 'no-scramble' ? virtual && { id: `${flavor}:${virtual.holding}:${wholeSides}`, wholeSides, practice: virtual.practice, holding: virtual.holding, setupAlg: virtual.setupAlg, moves: virtual.moves, resetKey: virtual.resetKey }
    : flavor === 'smart-setup' ? guided && { id, wholeSides, practice, holding, setupAlg: `${displayRotation(holding)} ${done}`.trim(), moves: guided.moves }
      : (setup ?? caseSetup) !== null && { id, wholeSides, practice, holding, setupAlg: `${displayRotation(holding)} ${setup ?? caseSetup}`.trim() };
  const steps = flavor === 'inverse' ? setup : flavor === 'smart-setup' ? guided?.plan.tokens.join(' ') ?? setup : undefined;
  const statusKey = flavor === 'smart-setup' && guided ? setupStatusKey(guided, practice) : null;
  const ready = withCube ? (flavor === 'no-scramble' ? virtual !== null : guided?.phase === 'ready') : !!of;
  const recognitionMs = (flavor === 'no-scramble' ? virtual : guided)?.recognitionMs ?? null;
  const shownAt = flavor === 'no-scramble' ? virtual?.shownAt ?? null : guided?.phase === 'ready' ? guided.readySince : null;
  const running = state === 'running';
  const nextLabel = t(scope === 'case' ? 'solve.result.retry' : 'trainer.noScramble.next');
  const autoNextIs = { seconds: withCube ? autoNext : null, armed: connected, paused: hidden };
  return (
    <>
      {header}
      {strip && shown && (
        <StripPortal primary>
          <button type="button" onClick={onNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}>{scope === 'case' ? <ReplayIcon /> : <NextIcon />}</button>
        </StripPortal>
      )}
      <PracticeTimer
        practice={practice}
        holding={holding}
        by={withCube ? 'cube' : 'hand'}
        label={t(shown ? 'practice.screen.result' : running && (!withCube || pressStopsCube) ? 'trainer.tapToStopAria' : withCube ? 'practice.screen.case' : 'trainer.hold.aria')}
        of={of || null}
        view={flavor === 'no-scramble' ? `${virtual?.setupAlg} ${virtual?.resetKey}` : setup ?? caseSetup ?? ''}
        guide={flavor === 'smart-setup' && guided && cubeState && (guided.phase === 'setup' || guided.phase === 'need-base')
          ? { state: cubeState, move: guided.phase === 'setup' ? guided.nextMove : { frame: holdingFrame(holding), alg: '' } } : null}
        head={steps === undefined ? <LaterPanel action={toolbar} lead={lead} /> : (
          <ScrambleHead action={toolbar} scramble={steps} tokens={guided ? guided.plan.tokens : steps?.split(' ') ?? []} done={flavor === 'smart-setup' && guided ? guided.doneTokens : null}
            undo={flavor === 'smart-setup' && guided?.phase === 'setup' ? guided.undo : ''} title={<><span className="shrink-0">{t('practice.setup.section')}</span>{lead}</>} />
        )}
        ready={ready}
        running={running}
        elapsed={elapsed}
        hold={withCube ? 'idle' : hold.phase}
        onPress={withCube || !ready || running ? undefined : hold.pressProps.onPointerDown}
        onStop={running && pressStopsCube ? (event) => { onlyStops(event.nativeEvent); onStopByHand(pressMoment(event.nativeEvent)); } : undefined}
        recognition={recognition && !shown ? { since: running ? null : shownAt, ms: running ? recognitionMs : null } : null}
        says={running ? flavor === 'no-scramble' && <button type="button" onClick={onReset} className={buttonClass('secondary')}>{t('trainer.noScramble.reset')}</button>
          : statusKey && <p className="text-center text-read text-balance text-secondary">{t(statusKey)}</p>}
        stats={stats}
        named={scope === 'case'}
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
