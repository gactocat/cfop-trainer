'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import { useCubeSolve } from '@/hooks/useCubeSolve';
import { useMounted } from '@/hooks/useMounted';
import { useKeepAwake } from '@/hooks/useNativeTimer';
import { usePllRandomSelection } from '@/hooks/usePllRandomSelection';
import { useCaseHolding, usePracticeHolding } from '@/hooks/usePracticeSettings';
import { usePracticeSetup } from '@/hooks/usePracticeSetup';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useT } from '@/hooks/useT';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import {
  addTwoSideAttempt, getServerSnapshot, getSnapshot, newId, setDrillSettings, subscribe, type TwoSideAttempt, type TwoSideWay,
} from '@/lib/drills/drill-store';
import { ANSWER_ROWS, caseWeights, pickCase, sessionSummary, turnedCase, twoSideCase, twoSideState, type TwoSideCase } from '@/lib/drills/pll-two-side';
import { selectionHaptic } from '@/lib/haptics';
import { invertAlg } from '@/lib/invert-alg';
import { isF2LSolved, isLastLayerOriented, isSolvedUpToLastLayerTurn, SOLVED, type Face } from '@/lib/smart-cube/cube-state';
import { holdingColours, holdingFrame } from '@/lib/smart-cube/holding';
import { subscribeTurns } from '@/lib/smart-cube-store';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { DEFAULT_MODE_CROSS } from '@/lib/solve/solve-modes';
import { remainingGuide } from '@/lib/test-cube-hints';
import { PLL_IDS, type PllId } from '@/types/pll';
import { Figure, Figures } from '../Figure';
import { cubeSolveStatus, ScrambleHead, SolveFrame } from '../SolveScreens';
import { SolveScale } from '../SolveScale';
import { CubeConnection } from '../SolveToolbar';
import { StripPortal, useSideStrip } from '../SideStrip';
import { buttonClass, CARD, Loader, NextIcon, primaryIconButtonClass, Segmented } from '../ui';
import { VirtualCube } from '../VirtualCube';
import { DrillResultGuide, DrillUseGuide, resultKey, USE_GUIDES } from './DrillGuide';
import { useDevOnly } from './F2LLookaheadDrill';

// The PLL two-side drill (developer mode only for now, docs/drills.md): a
// PLL seen from the front corner, the two sides in front and the top, with
// a random AUF on either side and held from a random side, named from the
// 21 (a quiz, no cube needed), or set up on a smart cube as guided and
// solved from what the two sides show, the case read from the turns
// (lib/drills/pll-two-side.ts). A session asks as many questions as there
// are cases in it (all 21, or those picked for PLL's Random), cases missed
// or slow lately more often; it ends with the share right, the median time
// and the slow and missed cases. Answers are kept on this device only.

/** A wrong turn on the cube is judged once the cube has been still this long in a PLL's state. */
const SETTLE_MS = 1200;
/** A right answer shows this long before the next question. */
const RIGHT_SHOWS_MS = 700;

type Phase = 'intro' | 'question' | 'answered' | 'summary';

interface Session {
  id: string;
  ids: readonly PllId[];
  asked: PllId[];
  attempts: TwoSideAttempt[];
}

interface Answer {
  attempt: TwoSideAttempt;
  /** The cube's way: the case its turns solve. */
  turned?: PllId | null;
}

export function PllTwoSideDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <Suspense fallback={null}><NamedCases /></Suspense>;
}

/** Cases named in the address (the Drills list's advice, `?cases=Gb,Ga`): drilled on their own until another set is chosen. */
function NamedCases() {
  const param = useSearchParams().get('cases') ?? '';
  const ids = param.split(',').filter((id): id is PllId => PLL_IDS.includes(id as PllId));
  return <TwoSideScreens key={param} named={ids.length ? ids : null} />;
}

const name = (id: PllId) => PLL_DEFINITIONS[id].name;

function TwoSideScreens({ named: given }: { named: PllId[] | null }) {
  const { t } = useT();
  const mounted = useMounted();
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { twoSideWay: way, twoSideSelected } = data.settings;
  const selection = usePllRandomSelection();
  const selectedIds = useMemo(() => PLL_IDS.filter((id) => selection.selected.has(id)), [selection.selected]);
  const useSelected = twoSideSelected && selectedIds.length > 0;
  const [named, setNamed] = useState(given);
  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const top = holdingColours(useCaseHolding('pll')).top;

  const [phase, setPhase] = useState<Phase>('intro');
  const [session, setSession] = useState<Session | null>(null);
  const [look, setLook] = useState<TwoSideCase | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const shownAt = useRef(0);
  const strip = useSideStrip();

  const ask = useCallback((current: Session) => {
    if (current.asked.length >= current.ids.length) {
      setPhase('summary');
      setLook(null);
      return;
    }
    const caseId = pickCase(current.ids, caseWeights(current.ids, getSnapshot().twoSide), current.asked);
    setSession({ ...current, asked: [...current.asked, caseId] });
    setLook(twoSideCase(caseId, top));
    setAnswer(null);
    setPhase('question');
  }, [top]);
  // The time runs from the question on screen.
  useEffect(() => { if (phase === 'question') shownAt.current = performance.now(); }, [phase, look]);

  const start = () => ask({ id: newId(), ids: named ?? (useSelected ? selectedIds : PLL_IDS), asked: [], attempts: [] });

  const record = useCallback((given: PllId | null, ms: number, turned?: PllId | null) => {
    if (!session || !look || phase !== 'question') return;
    const correct = way === 'cube' ? turned === look.caseId : given === look.caseId;
    const attempt: TwoSideAttempt = {
      id: newId(), session: session.id, at: new Date().toISOString(), way, caseId: look.caseId,
      answer: way === 'cube' ? turned ?? null : given, correct, ms: Math.round(ms),
    };
    addTwoSideAttempt(attempt);
    setSession({ ...session, attempts: [...session.attempts, attempt] });
    setAnswer({ attempt, ...(way === 'cube' ? { turned } : {}) });
    setPhase('answered');
  }, [session, look, phase, way]);

  const goOn = useCallback(() => { if (session) ask(session); }, [session, ask]);
  // A right answer goes on by itself; a wrong one waits for Next.
  useEffect(() => {
    if (phase !== 'answered' || !answer?.attempt.correct) return;
    const timer = setTimeout(goOn, RIGHT_SHOWS_MS);
    return () => clearTimeout(timer);
  }, [phase, answer, goOn]);
  useSpacebar(goOn, phase === 'answered' && !!answer && !answer.attempt.correct);

  if (!mounted) return null;

  if (phase === 'intro' || !session) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <DrillUseGuide guide={way === 'cube' ? USE_GUIDES.twoSideCube : USE_GUIDES.twoSideQuiz} />
        <section data-ui="TwoSideDrill.intro" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-4 p-5 sm:p-6`}>
          <div className="size-48 sm:size-56">
            <VirtualCube practice={null} holding={null} still guide={{ state: SOLVED, move: { frame: holdingFrame(holdingWithTop(top)), alg: '' } }} className="h-full w-full" />
          </div>
          <div className="flex flex-col items-center gap-2">
            <Segmented label={t('drills.twoSide.way')} value={way} onChange={(value: TwoSideWay) => setDrillSettings({ twoSideWay: value })}
              options={[{ value: 'quiz', label: t('drills.twoSide.quiz') }, { value: 'cube', label: t('drills.twoSide.cube') }]} />
            <Segmented label={t('drills.twoSide.set')} value={named ? 'named' : useSelected ? 'selected' : 'all'}
              onChange={(value) => {
                if (value === 'named') return;
                setNamed(null);
                setDrillSettings({ twoSideSelected: value === 'selected' });
              }}
              options={[
                { value: 'all', label: t('drills.twoSide.all') },
                { value: 'selected', label: t('drills.twoSide.selected', { count: selectedIds.length }), disabled: selectedIds.length === 0 },
                ...(named ? [{ value: 'named', label: t('drills.twoSide.named', { count: named.length }) }] : []),
              ]} />
          </div>
          {way === 'cube' && !connected ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-center text-sm text-zinc-500 dark:text-zinc-400">{t('drills.connect')}</p>
              <CubeConnection />
            </div>
          ) : (
            <button data-ui="TwoSideDrill.start" type="button" onClick={start} className={buttonClass('primary')}>{t('drills.twoSide.start')}</button>
          )}
        </section>
      </div>
    );
  }

  if (phase === 'summary') return <Summary session={session} onAgain={start} />;

  const progress = (
    <span data-ui="TwoSideDrill.progress" className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
      {session.asked.length} / {session.ids.length}
    </span>
  );
  const wrong = answer && !answer.attempt.correct;
  const nextLabel = t('trainer.noScramble.next');
  const nextButton = wrong && (strip ? (
    <StripPortal primary>
      <button type="button" onClick={goOn} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
    </StripPortal>
  ) : (
    <button data-ui="TwoSideDrill.next" type="button" onClick={goOn} className={buttonClass('primary', 'sm')}>{nextLabel}</button>
  ));

  if (way === 'cube') {
    return (
      <SolveScale value>
        <CubeQuestion look={look} answer={answer} active={phase === 'question'} progress={progress}
          onSkip={() => record(null, performance.now() - shownAt.current, null)}
          onTurned={(turned, ms) => record(null, ms, turned)} next={nextButton} />
      </SolveScale>
    );
  }

  return (
    <section data-ui="TwoSideDrill.quiz" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-3 p-4 sm:p-5`}>
      <div className="flex w-full items-center justify-between">
        {progress}
        <button type="button" disabled={phase !== 'question'} onClick={() => record(null, performance.now() - shownAt.current)}
          className={buttonClass('ghost', 'sm')}>{t('drills.twoSide.skip')}</button>
      </div>
      <div data-ui="TwoSideDrill.cube" className="size-56 sm:size-64">
        {look && (
          <VirtualCube practice={null} holding={null} still className="h-full w-full"
            guide={guideFor(look)} />
        )}
      </div>
      <Feedback answer={answer} next={nextButton} />
      <Answers look={look} answer={answer} disabled={phase !== 'question'}
        onAnswer={(id) => record(id, performance.now() - shownAt.current)} />
    </section>
  );
}

/** The look as the cube shows it, held as its setup leaves it. */
function guideFor(look: TwoSideCase) {
  const { state, frame } = twoSideState(look);
  return { state, move: { frame, alg: '' } };
}

/** A holding with `top` on top, for the intro's cube. */
const holdingWithTop = (top: ReturnType<typeof holdingColours>['top']) => twoSideCase('T', top, () => 0).holding;

/**
 * The 21 names, a row per family of look-alikes, wide enough to press on a
 * phone. Answered, the right one turns green and a wrong pick red.
 */
function Answers({ look, answer, disabled, onAnswer }: { look: TwoSideCase | null; answer: Answer | null; disabled: boolean; onAnswer: (id: PllId) => void }) {
  const { t } = useT();
  return (
    <div data-ui="TwoSideDrill.answers" role="group" aria-label={t('drills.twoSide.answers')} className="flex w-full flex-col gap-1.5">
      {ANSWER_ROWS.map((row) => (
        // Each row centred, its buttons a sixth of the width (the widest row has six).
        <div key={row[0]} className="flex justify-center gap-1.5">
          {row.map((id) => {
            const right = answer && look?.caseId === id;
            const picked = answer?.attempt.answer === id && !answer.attempt.correct;
            return (
              <button key={id} type="button" translate="no" disabled={disabled}
                onClick={() => { selectionHaptic(); onAnswer(id); }}
                className={`h-11 w-[calc((100%-1.875rem)/6)] rounded-lg border font-mono text-sm font-semibold transition-colors disabled:cursor-default ${right
                  ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600'
                  : picked ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-600'
                    : 'border-zinc-200 bg-white text-zinc-800 hover:border-emerald-600 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-emerald-500'}`}>
                {id}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The answer's line, kept in place before it comes: right and its time, or the case it was. */
function Feedback({ answer, next }: { answer: Answer | null; next: ReactNode }) {
  const { t } = useT();
  const attempt = answer?.attempt;
  return (
    <div data-ui="TwoSideDrill.feedback" aria-live="polite" className="flex min-h-9 w-full items-center justify-center gap-3 text-sm font-medium">
      {attempt && (attempt.correct ? (
        <span className="text-emerald-700 dark:text-emerald-300">
          {t('drills.twoSide.correct')} <span translate="no" className="ml-1 font-mono tabular-nums">{formatSolveTime(attempt.ms, { recog: true })}</span>
        </span>
      ) : (
        <>
          <span className="text-rose-700 dark:text-rose-300">
            {answer.turned !== undefined && t(answer.turned ? 'drills.twoSide.turned' : 'drills.twoSide.notRead', { name: answer.turned ? name(answer.turned) : '' })}
            {answer.turned !== undefined && ' · '}
            {t('drills.twoSide.wrong', { name: name(attempt.caseId) })}
          </span>
          {next}
        </>
      ))}
    </div>
  );
}

/**
 * The case set up on a smart cube: its setup guided turn by turn from
 * wherever the cube is (as a solve's scramble is), then the first turn
 * after it ends the recognition and the turns are read: the cube solved
 * but for the AUF is right; still in a PLL's state for a moment after a
 * turn off the top's axis, the case those turns solve is the answer.
 */
function CubeQuestion({ look, answer, active, progress, onSkip, onTurned, next }: {
  look: TwoSideCase | null;
  answer: Answer | null;
  active: boolean;
  progress: ReactNode;
  onSkip: () => void;
  onTurned: (turned: PllId | null, recognitionMs: number) => void;
  next: ReactNode;
}) {
  const { t } = useT();
  const cube = useSmartCube();
  const holding = usePracticeHolding('pll');
  const frame = holdingFrame(holding);
  const colours = holdingColours(holding);
  // The look's own AUFs, as face turns found by the solver, varied (random practice's noise).
  const setup = usePracticeSetup(look ? { kind: 'pll', plain: look.setup, noise: true, draw: `${look.caseId}${look.setup}` } : null);
  const connected = cube.status === 'connected';
  const cubeSolve = useCubeSolve({
    mode: 'll', cross: DEFAULT_MODE_CROSS, active: active && connected, scramble: setup || null, holding: colours,
    onStart: (ms) => { recognition.current = ms; },
    onStop: () => {},
  });
  const screen = cubeSolve.screen;
  const recognition = useRef(0);
  const phase = useRef(screen?.phase ?? null);
  useEffect(() => { phase.current = screen?.phase ?? null; });
  const solving = useRef<{ face: Face; amount: number }[]>([]);
  useEffect(() => { if (screen?.phase === 'ready') solving.current = []; }, [screen?.phase]);
  const callbacks = useRef({ onTurned });
  useEffect(() => { callbacks.current = { onTurned }; });

  // The turns from the first after the setup, read as they come.
  useEffect(() => {
    if (!active || !connected) return;
    const ll = frame.U;
    let settle: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const off = subscribeTurns((turn) => {
      if (done || (phase.current !== 'ready' && phase.current !== 'running')) return;
      solving.current.push({ face: turn.face, amount: turn.amount });
      if (settle) clearTimeout(settle);
      settle = null;
      if (isSolvedUpToLastLayerTurn(turn.state, ll)) {
        done = true;
        callbacks.current.onTurned(look?.caseId ?? null, recognition.current);
        return;
      }
      const offAxis = solving.current.some((s) => s.face !== ll && s.face !== frame.D);
      if (offAxis && isF2LSolved(turn.state, ll) && isLastLayerOriented(turn.state, ll)) {
        const turns = [...solving.current];
        settle = setTimeout(() => {
          done = true;
          callbacks.current.onTurned(turnedCase(turns, frame.D), recognition.current);
        }, SETTLE_MS);
      }
    });
    return () => {
      off();
      if (settle) clearTimeout(settle);
    };
  }, [active, connected, frame, look]);

  // For the developer cube: the setup still to make, and the case's own solution (undoing the setup).
  useOfferTestCubeMoves(!active || !setup ? [] : [
    { kind: 'setup', alg: screen?.phase === 'scramble' ? remainingGuide(screen.tokens, screen) : '', grip: frame },
    { kind: 'solution', alg: invertAlg(setup), grip: frame },
  ]);
  useKeepAwake(connected);

  const tokens = screen?.routeKind === 'reroute' ? screen.tokens : setup?.split(' ') ?? [];
  const done = answer ? tokens.length : !screen ? null : screen.phase === 'ready' || screen.phase === 'running' ? tokens.length : screen.routeKind === null ? null : screen.doneTokens;
  const cubeStatus = active && setup ? cubeSolveStatus(screen, cube.state !== null) : null;
  const status = !connected ? t('drills.connect')
    : cubeStatus ? (cubeStatus === 'solve.cube.syncing' || cubeStatus === 'solve.cube.routing' ? <Loader label={t(cubeStatus)} /> : t(cubeStatus))
      : screen?.phase === 'ready' || screen?.phase === 'running' ? t('drills.twoSide.ready') : null;
  const guide = cube.state ? { state: cube.state, move: screen?.phase === 'scramble' ? screen.nextMove : { frame, alg: '' } } : null;
  return (
    <SolveFrame
      label={t('drills.twoSide.title')}
      cube={guide && <VirtualCube practice={null} holding={null} guide={guide} still className="h-full w-full" />}
      cubeSize="large"
      className="large:[--solve-room:13rem] large:[--solve-tail:2.25rem]"
      head={(
        <ScrambleHead
          toolbar={!answer && <button type="button" onClick={onSkip} className={buttonClass('ghost', 'sm')}>{t('drills.twoSide.skip')}</button>}
          lead={progress}
          action={<CubeConnection />}
          scramble={setup}
          tokens={tokens}
          done={done}
          undo={screen?.phase === 'scramble' ? screen.undo : ''}
          rerouted={screen?.routeKind === 'reroute'}
          status={answer ? undefined : status}
          lines={3}
          title={t('practice.setup.section')}
        />
      )}
      tail={answer && <Feedback answer={answer} next={next} />}
    />
  );
}

function Summary({ session, onAgain }: { session: Session; onAgain: () => void }) {
  const { t } = useT();
  const summary = sessionSummary(session.attempts);
  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <DrillResultGuide summary={resultKey('twoSide.result')} rows={[
        ['Median', resultKey('twoSide.median')], ['Cases', resultKey('twoSide.cases')],
        ['Slow', resultKey('twoSide.slow')], ['Missed', resultKey('twoSide.missed')],
      ]} />
      <section data-ui="TwoSideDrill.summary" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-5 p-5 sm:p-6`}>
        <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{t('drills.sessionDone')}</h2>
        <Figures fill className="w-full">
          <Figure label="Correct" value={`${Math.round(summary.share * 100)}%`} />
          <Figure label="Median" value={formatSolveTime(summary.medianMs, { recog: true })} />
          <Figure label="Cases" value={summary.count} />
        </Figures>
        {summary.slow.length > 0 && (
          <CaseRow label="Slow">
            {summary.slow.map((a) => (
              <CasePill key={a.id}>{a.caseId} {formatSolveTime(a.ms, { recog: true })}</CasePill>
            ))}
          </CaseRow>
        )}
        {summary.missed.length > 0 && (
          <CaseRow label="Missed">
            {summary.missed.map((id) => <CasePill key={id} missed>{id}</CasePill>)}
          </CaseRow>
        )}
        <button data-ui="TwoSideDrill.again" type="button" onClick={onAgain} className={buttonClass('primary')}>{t('drills.twoSide.again')}</button>
      </section>
    </div>
  );
}

/** A case's name as written (Ua, not UA), with its time. */
export function CasePill({ missed = false, children }: { missed?: boolean; children: ReactNode }) {
  return (
    <span translate="no" className={`inline-flex h-6 items-center rounded-md border border-zinc-200 px-2 font-mono text-xs font-semibold tabular-nums dark:border-zinc-700 ${missed
      ? 'text-rose-700 dark:text-rose-300' : 'text-zinc-700 dark:text-zinc-300'}`}>
      {children}
    </span>
  );
}

export function CaseRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col items-center gap-1.5">
      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{label}</span>
      <div className="flex flex-wrap justify-center gap-1.5">{children}</div>
    </div>
  );
}
