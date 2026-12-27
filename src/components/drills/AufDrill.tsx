'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useAlgorithms } from '@/hooks/useAlgorithms';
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
import { handTime, pressMoment } from '@/lib/hold-timer';
import {
  addAufAttempt, getServerSnapshot, getSnapshot, newId, setDrillSettings, subscribe, type AufAttempt, type AufWay,
} from '@/lib/drills/drill-store';
import {
  AUF_CHOICES, AUF_MOVES, aufClean, aufQuestion, aufState, cleanTurns, questionAlgorithm, readAufAttempt,
  type AufAsk, type AufQuarter, type AufQuestion, type AufReading, type AufTurn,
} from '@/lib/drills/auf-predict';
import { caseWeights, median, pickCase } from '@/lib/drills/pll-two-side';
import { selectionHaptic } from '@/lib/haptics';
import { isF2LSolved, isLastLayerOriented, SOLVED, stateEquals } from '@/lib/smart-cube/cube-state';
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
import { buttonClass, CARD, Icon, LinkChip, Loader, NextIcon, Panel, primaryIconButtonClass, Segmented } from '../ui';
import { VirtualCube } from '../VirtualCube';
import { DrillBars, Swatch } from './DrillBars';
import { DrillResultGuide, DrillUseGuide, USE_GUIDES } from './DrillGuide';
import { useDevOnly } from './F2LLookaheadDrill';
import { CaseRow } from './PllTwoSideDrill';

// The AUF drill (developer mode only for now, docs/drills.md): a PLL with
// its algorithm, and the turn of the top before it or after it
// (lib/drills/auf-predict.ts). As a quiz, the case is shown as the 3D cube
// shows it with the algorithm starred for it, and the AUF picked from
// none, U, U' and U2. On a smart cube, the case is set up as guided with
// the top turned either side, and the AUF, the algorithm and the AUF are
// turned in one go: each AUF's extra quarters (U then U' back) and the stop
// before the AUF after are read from the turns. Ten questions make a
// session, cases missed lately asked more often. Kept on this device only.

/** Questions (or attempts) in a session. */
export const AUF_SESSION = 10;
/** A right answer shows this long before the next question. */
const RIGHT_SHOWS_MS = 700;
/** The cube still this long in a PLL's state (the algorithm turned from the wrong side, or the AUF after left out) ends the attempt. */
const SETTLE_MS = 2500;

type Phase = 'intro' | 'question' | 'answered' | 'summary';

interface Session {
  id: string;
  way: AufWay;
  ids: readonly PllId[];
  asked: PllId[];
  attempts: AufAttempt[];
}

interface Answer {
  attempt: AufAttempt;
  /** On a cube: the turns as read, and the quarters they were read from. */
  reading?: AufReading | null;
  quarters?: AufQuarter[];
}

export function AufDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <AufScreens />;
}

const aufName = (turn: AufTurn, none: string) => (turn === 0 ? none : AUF_MOVES[turn]);

function AufScreens() {
  const { t } = useT();
  const mounted = useMounted();
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { aufWay: way, aufAsk, aufSelected } = data.settings;
  const selection = usePllRandomSelection();
  const selectedIds = useMemo(() => PLL_IDS.filter((id) => selection.selected.has(id)), [selection.selected]);
  const useSelected = aufSelected && selectedIds.length > 0;
  const algorithms = useAlgorithms();
  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const top = holdingColours(useCaseHolding('pll')).top;
  const strip = useSideStrip();

  const [phase, setPhase] = useState<Phase>('intro');
  const [session, setSession] = useState<Session | null>(null);
  const [question, setQuestion] = useState<AufQuestion | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const shownAt = useRef(0);

  const starred = useCallback((id: PllId) => algorithms.starredFor(id)?.algorithm ?? null, [algorithms]);
  const ask = useCallback((current: Session) => {
    if (current.asked.length >= AUF_SESSION) {
      setPhase('summary');
      setQuestion(null);
      return;
    }
    const history = getSnapshot().auf.filter((a) => a.way === current.way);
    const caseId = pickCase(current.ids, caseWeights(current.ids, history), current.asked);
    // On a cube the AUF before is turned too: the case comes with the top turned either side.
    setQuestion(aufQuestion(caseId, questionAlgorithm(caseId, starred(caseId)), current.way === 'cube' ? 'pre' : aufAsk, top));
    setSession({ ...current, asked: [...current.asked, caseId] });
    setAnswer(null);
    setPhase('question');
  }, [aufAsk, top, starred]);
  useEffect(() => { if (phase === 'question') shownAt.current = performance.now(); }, [phase, question]);

  const start = () => ask({ id: newId(), way, ids: useSelected ? selectedIds : PLL_IDS, asked: [], attempts: [] });

  const save = useCallback((attempt: AufAttempt, extra: Omit<Answer, 'attempt'> = {}) => {
    if (!session) return;
    addAufAttempt(attempt);
    setSession({ ...session, attempts: [...session.attempts, attempt] });
    setAnswer({ attempt, ...extra });
    setPhase('answered');
  }, [session]);

  /** `at`: the answer's press, by its own time (pressMoment). */
  const quizAnswer = (given: AufTurn | null, at: number) => {
    if (!session || !question || phase !== 'question') return;
    save({
      id: newId(), session: session.id, at: new Date().toISOString(), way: 'quiz', caseId: question.caseId, ask: question.ask,
      answer: given, correct: given !== null && question.answers.includes(given), ms: handTime(shownAt.current, at, performance.now()),
    });
  };

  const cubeDone = (reading: AufReading | null, quarters: AufQuarter[]) => {
    if (!session || !question || phase !== 'question') return;
    save({
      id: newId(), session: session.id, at: new Date().toISOString(), way: 'cube', caseId: question.caseId,
      correct: reading ? aufClean(reading) : false, ms: Math.round(reading?.ms ?? 0),
      preExtra: reading?.pre.extra ?? 0, postExtra: reading?.post?.extra ?? 0, gapMs: reading?.gapMs ?? null,
      solved: reading?.solved ?? false, algorithm: reading?.algorithm ?? null,
    }, { reading, quarters });
  };

  const goOn = useCallback(() => { if (session) ask(session); }, [session, ask]);
  // A right answer in the quiz goes on by itself; a wrong one, and every attempt on the cube, waits for Next.
  useEffect(() => {
    if (phase !== 'answered' || !answer?.attempt.correct || answer.attempt.way !== 'quiz') return;
    const timer = setTimeout(goOn, RIGHT_SHOWS_MS);
    return () => clearTimeout(timer);
  }, [phase, answer, goOn]);
  const waits = phase === 'answered' && !!answer && (answer.attempt.way === 'cube' || !answer.attempt.correct);
  useSpacebar(goOn, waits);

  if (!mounted) return null;

  if (phase === 'intro' || !session) {
    const guide = way === 'cube' ? USE_GUIDES.aufCube : aufAsk === 'pre' ? USE_GUIDES.aufPre : USE_GUIDES.aufPost;
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <DrillUseGuide guide={guide} />
        <section data-ui="AufDrill.intro" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-4 p-5 sm:p-6`}>
          <div className="size-48 sm:size-56">
            <IntroCube top={top} />
          </div>
          <div className="flex flex-col items-center gap-2">
            <Segmented label={t('drills.twoSide.way')} value={way} onChange={(value: AufWay) => setDrillSettings({ aufWay: value })}
              options={[{ value: 'quiz', label: t('drills.twoSide.quiz') }, { value: 'cube', label: t('drills.twoSide.cube') }]} />
            {way === 'quiz' && (
              <Segmented label={t('drills.auf.ask')} value={aufAsk} onChange={(value: AufAsk) => setDrillSettings({ aufAsk: value })}
                options={[{ value: 'post', label: t('drills.auf.askPost') }, { value: 'pre', label: t('drills.auf.askPre') }]} />
            )}
            <Segmented label={t('drills.twoSide.set')} value={useSelected ? 'selected' : 'all'}
              onChange={(value) => setDrillSettings({ aufSelected: value === 'selected' })}
              options={[
                { value: 'all', label: t('drills.twoSide.all') },
                { value: 'selected', label: t('drills.twoSide.selected', { count: selectedIds.length }), disabled: selectedIds.length === 0 },
              ]} />
          </div>
          {way === 'cube' && !connected ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-center text-sm text-zinc-500 dark:text-zinc-400">{t('drills.connect')}</p>
              <CubeConnection />
            </div>
          ) : (
            <button data-ui="AufDrill.start" type="button" onClick={start} className={buttonClass('primary')}>{t('drills.twoSide.start')}</button>
          )}
        </section>
      </div>
    );
  }

  if (phase === 'summary') return <Summary session={session} onAgain={start} />;

  const progress = (
    <span data-ui="AufDrill.progress" className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
      {session.asked.length} / {AUF_SESSION}
    </span>
  );
  const nextLabel = t('trainer.noScramble.next');
  const nextButton = waits && (strip ? (
    <StripPortal primary>
      <button type="button" onClick={goOn} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
    </StripPortal>
  ) : (
    <button data-ui="AufDrill.next" type="button" onClick={goOn} className={buttonClass('primary', 'sm')}>{nextLabel}</button>
  ));

  if (session.way === 'cube') {
    if (phase === 'answered' && answer) {
      return <CubeResult answer={answer} session={session} next={nextButton} onNext={goOn} strip={strip !== null} />;
    }
    return (
      <SolveScale value>
        <CubeAttempt question={question} active={phase === 'question'} progress={progress} starred={question ? starred(question.caseId) : null}
          onSkip={() => cubeDone(null, [])} onDone={cubeDone} />
      </SolveScale>
    );
  }

  return (
    <section data-ui="AufDrill.quiz" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-3 p-4 sm:p-5`}>
      <div className="flex w-full items-center justify-between">
        {progress}
        <button type="button" disabled={phase !== 'question'} onClick={(event) => quizAnswer(null, pressMoment(event.nativeEvent))}
          className={buttonClass('ghost', 'sm')}>{t('drills.twoSide.skip')}</button>
      </div>
      <div data-ui="AufDrill.cube" className="size-56 sm:size-64">
        {question && <VirtualCube practice={null} holding={null} still className="h-full w-full" guide={guideFor(question)} />}
      </div>
      {question && (
        <div data-ui="AufDrill.algorithm" className="flex w-full flex-col items-center gap-1 text-center">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
            {t(question.ask === 'pre' ? 'drills.auf.questionPre' : 'drills.auf.questionPost')}
          </span>
          <code translate="no" className="font-mono text-sm text-zinc-600 dark:text-zinc-300">{question.algorithm}</code>
        </div>
      )}
      <QuizFeedback question={question} answer={answer} next={nextButton} />
      <AufAnswers question={question} answer={answer} disabled={phase !== 'question'} onAnswer={quizAnswer} />
    </section>
  );
}

/** The question's case as the cube shows it, held as its setup leaves it. */
function guideFor(question: AufQuestion) {
  const { state, frame } = aufState(question);
  return { state, move: { frame, alg: '' } };
}

function IntroCube({ top }: { top: ReturnType<typeof holdingColours>['top'] }) {
  const question = useMemo(() => aufQuestion('T', questionAlgorithm('T', null), 'post', top, () => 0), [top]);
  const { frame } = aufState(question);
  return <VirtualCube practice={null} holding={null} still guide={{ state: SOLVED, move: { frame, alg: '' } }} className="h-full w-full" />;
}

/** None, U, U', U2: answered, the right ones turn green and a wrong pick red. */
function AufAnswers({ question, answer, disabled, onAnswer }: {
  question: AufQuestion | null; answer: Answer | null; disabled: boolean; onAnswer: (turn: AufTurn, at: number) => void;
}) {
  const { t } = useT();
  return (
    // The right answers as data, for the drills' browser checks (scripts/verify-drills-ll-browser.mts).
    <div data-ui="AufDrill.answers" data-answers={question?.answers.join(' ')} role="group" aria-label={t('drills.auf.answers')} className="grid w-full grid-cols-4 gap-1.5">
      {AUF_CHOICES.map((turn) => {
        const right = answer && question?.answers.includes(turn);
        const picked = answer?.attempt.answer === turn && !answer.attempt.correct;
        return (
          <button key={turn} type="button" translate={turn === 0 ? undefined : 'no'} disabled={disabled}
            onClick={(event) => { selectionHaptic(); onAnswer(turn, pressMoment(event.nativeEvent)); }}
            className={`h-11 rounded-lg border text-sm font-semibold transition-colors disabled:cursor-default ${turn === 0 ? '' : 'font-mono'} ${right
              ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600'
              : picked ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-600'
                : 'border-zinc-200 bg-white text-zinc-800 hover:border-emerald-600 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-emerald-500'}`}>
            {aufName(turn, t('drills.auf.none'))}
          </button>
        );
      })}
    </div>
  );
}

/** The answer's line, kept in place before it comes: right and its time, or the right AUF. */
function QuizFeedback({ question, answer, next }: { question: AufQuestion | null; answer: Answer | null; next: ReactNode }) {
  const { t } = useT();
  const attempt = answer?.attempt;
  const right = question ? question.answers.map((turn) => aufName(turn, t('drills.auf.none'))).join(' / ') : '';
  return (
    <div data-ui="AufDrill.feedback" aria-live="polite" className="flex min-h-9 w-full items-center justify-center gap-3 text-sm font-medium">
      {attempt && (attempt.correct ? (
        <span className="text-emerald-700 dark:text-emerald-300">
          {t('drills.twoSide.correct')} <span translate="no" className="ml-1 font-mono tabular-nums">{formatSolveTime(attempt.ms, { recog: true })}</span>
        </span>
      ) : (
        <>
          <span className="text-rose-700 dark:text-rose-300">{t('drills.auf.wrong', { auf: right })}</span>
          {next}
        </>
      ))}
    </div>
  );
}

/**
 * The case set up on a smart cube as guided, then turned in one go: the
 * attempt ends when the cube is solved, or when it has been still for a
 * moment in a PLL's state after the algorithm (turned from the wrong side,
 * or the AUF after left out).
 */
function CubeAttempt({ question, active, progress, starred, onSkip, onDone }: {
  question: AufQuestion | null;
  active: boolean;
  progress: ReactNode;
  starred: string | null;
  onSkip: () => void;
  onDone: (reading: AufReading | null, quarters: AufQuarter[]) => void;
}) {
  const { t } = useT();
  const cube = useSmartCube();
  const holding = usePracticeHolding('pll');
  const frame = holdingFrame(holding);
  const colours = holdingColours(holding);
  const cubeClock = cube.link?.capabilities.cubeClock ?? true;
  const setup = usePracticeSetup(question ? { kind: 'pll', plain: question.setup, noise: true, draw: `${question.caseId}${question.setup}` } : null);
  const connected = cube.status === 'connected';
  const cubeSolve = useCubeSolve({
    mode: 'll', cross: DEFAULT_MODE_CROSS, active: active && connected, scramble: setup || null, holding: colours,
    onStart: () => {},
    onStop: () => {},
  });
  const screen = cubeSolve.screen;
  const phase = useRef(screen?.phase ?? null);
  useEffect(() => { phase.current = screen?.phase ?? null; });
  const callbacks = useRef({ onDone, starred, cubeClock, caseId: question?.caseId });
  useEffect(() => { callbacks.current = { onDone, starred, cubeClock, caseId: question?.caseId }; });

  // The turns from the first after the setup, read once the cube is solved or still in a PLL's state.
  useEffect(() => {
    if (!active || !connected) return;
    const quarters: AufQuarter[] = [];
    let settle: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const finish = () => {
      done = true;
      const { onDone: report, starred: mine, cubeClock: clock, caseId } = callbacks.current;
      report(caseId ? readAufAttempt(quarters, frame, caseId, mine, clock) : null, quarters);
    };
    const off = subscribeTurns((turn) => {
      if (done || (phase.current !== 'ready' && phase.current !== 'running')) return;
      quarters.push({ face: turn.face, amount: turn.amount, cubeTime: turn.cubeTime, state: turn.state });
      if (settle) clearTimeout(settle);
      settle = null;
      const offTop = quarters.some((q) => q.face !== frame.U);
      if (!offTop) return;
      if (stateEquals(turn.state, SOLVED)) { finish(); return; }
      if (isF2LSolved(turn.state, frame.U) && isLastLayerOriented(turn.state, frame.U)) settle = setTimeout(finish, SETTLE_MS);
    });
    return () => {
      off();
      if (settle) clearTimeout(settle);
    };
  }, [active, connected, frame]);

  // For the developer cube: the setup still to make, and the case turned cleanly (the AUF, the algorithm, the AUF).
  useOfferTestCubeMoves(!active || !setup || !question ? [] : [
    { kind: 'setup', alg: screen?.phase === 'scramble' ? remainingGuide(screen.tokens, screen) : '', grip: frame },
    { kind: 'solution', alg: cleanTurns(question), grip: frame },
  ]);
  useKeepAwake(connected);

  const tokens = screen?.routeKind === 'reroute' ? screen.tokens : setup?.split(' ') ?? [];
  const done = !screen ? null : screen.phase === 'ready' || screen.phase === 'running' ? tokens.length : screen.routeKind === null ? null : screen.doneTokens;
  const cubeStatus = active && setup ? cubeSolveStatus(screen, cube.state !== null) : null;
  const status = !connected ? t('drills.connect')
    : cubeStatus ? (cubeStatus === 'solve.cube.syncing' || cubeStatus === 'solve.cube.routing' ? <Loader label={t(cubeStatus)} /> : t(cubeStatus))
      : screen?.phase === 'ready' || screen?.phase === 'running' ? t('drills.auf.ready') : null;
  const guide = cube.state ? { state: cube.state, move: screen?.phase === 'scramble' ? screen.nextMove : { frame, alg: '' } } : null;
  return (
    <SolveFrame
      label={t('drills.auf.title')}
      cube={guide && <VirtualCube practice={null} holding={null} guide={guide} still className="h-full w-full" />}
      cubeSize="large"
      className="large:[--solve-room:13rem] large:[--solve-tail:2.25rem]"
      head={(
        <ScrambleHead
          toolbar={<button type="button" onClick={onSkip} className={buttonClass('ghost', 'sm')}>{t('drills.twoSide.skip')}</button>}
          lead={progress}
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
    />
  );
}

const sideText = (extra: number | undefined) => (extra === undefined ? '-' : extra === 0 ? 'OK' : `+${extra}`);

/** An attempt on the cube: its AUFs, the stop before the AUF after, its time, its turns on a line, and the session so far. */
function CubeResult({ answer, session, next, onNext, strip }: { answer: Answer; session: Session; next: ReactNode; onNext: () => void; strip: boolean }) {
  const { t } = useT();
  const { attempt, reading, quarters = [] } = answer;
  const verdicts: string[] = [];
  if (!reading) verdicts.push(t('drills.auf.skipped'));
  else {
    if (!reading.solved) verdicts.push(t('drills.auf.notSolved'));
    if (reading.pre.extra > 0) verdicts.push(t('drills.auf.extraPre'));
    if ((reading.post?.extra ?? 0) > 0) verdicts.push(t('drills.auf.extraPost'));
    if (reading.gapLong) verdicts.push(t('drills.auf.longGap'));
  }
  const clean = attempt.correct && !reading?.gapLong;
  return (
    <div data-ui="AufDrill.result" className="mx-auto w-full max-w-3xl space-y-4">
      <DrillResultGuide summary={'drillGuide.auf.result.cube'} rows={[
        ['Pre-AUF', 'drillGuide.auf.preAuf'], ['Post-AUF', 'drillGuide.auf.postAuf'],
        ['Gap', 'drillGuide.auf.gap'], ['Time', 'drillGuide.auf.time'],
      ]} />
      <section className={`${CARD} flex flex-col items-center gap-5 p-4 sm:p-6`}>
        <div className="flex w-full items-center justify-between">
          <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{session.attempts.length} / {AUF_SESSION}</span>
          <span translate="no" className="font-mono text-sm font-semibold text-zinc-700 dark:text-zinc-200">{attempt.caseId}</span>
          <span className="w-10" />
        </div>
        <Figures fill className="w-full max-w-xl">
          <Figure label="Pre-AUF" value={sideText(reading?.pre.extra)} />
          <Figure label="Post-AUF" value={reading?.post ? sideText(reading.post.extra) : '-'} />
          <Figure label="Gap" value={formatSolveTime(reading?.gapMs ?? null)} />
          <Figure label="Time" value={formatSolveTime(reading ? reading.ms : null)} />
        </Figures>
        {reading && quarters.length > 0 && <AufTimeline quarters={quarters} reading={reading} />}
        <p data-ui="AufDrill.verdict" className={`text-center text-sm font-medium ${clean ? 'text-emerald-700 dark:text-emerald-300' : 'text-zinc-600 dark:text-zinc-300'}`}>
          {clean ? t('drills.auf.clean') : verdicts.join(' ')}
        </p>
        {reading?.algorithm && (
          <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
            {t('drills.auf.algorithm')}: <code translate="no" className="font-mono text-zinc-700 dark:text-zinc-300">{reading.algorithm}</code>
          </p>
        )}
        {strip ? next : (
          <button type="button" onClick={onNext} className={buttonClass('primary')}>
            {t(session.attempts.length >= AUF_SESSION ? 'drills.auf.toSummary' : 'trainer.noScramble.next')}
            <kbd className="ml-2 hidden font-mono text-[10px] font-normal opacity-70 sm:inline">Space</kbd>
          </button>
        )}
      </section>
      <Panel title={t(session.attempts.length >= AUF_SESSION ? 'drills.sessionDone' : 'drills.session')} icon={<Icon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Icon>}
        aside={<span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{session.attempts.length} / {AUF_SESSION}</span>}>
        <div className={`${CARD} p-3 sm:p-4`}>
          <SessionBars attempts={session.attempts} />
        </div>
      </Panel>
    </div>
  );
}

/**
 * One attempt's quarter turns on a line in time from the first: the AUFs'
 * turns blue (amber when more than needed), the algorithm's grey, the stop
 * before the AUF after shaded.
 */
function AufTimeline({ quarters, reading }: { quarters: readonly AufQuarter[]; reading: AufReading }) {
  const { t } = useT();
  const start = quarters[0].cubeTime;
  const span = Math.max(500, quarters[quarters.length - 1].cubeTime - start);
  const pad = span * 0.03;
  const x = (time: number) => ((time - start + pad) / (span + 2 * pad)) * 100;
  const step = [0.5, 1, 2, 5].find((s) => span / 1000 / s <= 8) ?? 10;
  const ticks = Array.from({ length: Math.floor(span / 1000 / step) + 1 }, (_, i) => i * step);
  const kind = (i: number) => (i < reading.first ? 'pre' : reading.postFrom !== null && i > reading.postFrom ? 'post' : 'alg');
  const gap = reading.gapMs !== null && reading.postFrom !== null ? { from: quarters[reading.postFrom].cubeTime, to: quarters[reading.postFrom + 1].cubeTime } : null;
  return (
    <figure data-ui="AufDrill.timeline" className="w-full">
      <div className="relative h-14 w-full" aria-hidden>
        {gap && (
          <span className={`absolute top-1 bottom-1 rounded-sm ${reading.gapLong ? 'bg-rose-500/15 dark:bg-rose-400/20' : 'bg-zinc-400/15 dark:bg-zinc-500/20'}`}
            style={{ left: `${x(gap.from)}%`, width: `${Math.max(0.5, x(gap.to) - x(gap.from))}%` }} />
        )}
        <span className="absolute top-1/2 right-0 left-0 h-px bg-zinc-300 dark:bg-zinc-700" />
        {quarters.map((q, i) => {
          const k = kind(i);
          const extra = k === 'pre' ? reading.pre.extra > 0 : k === 'post' ? (reading.post?.extra ?? 0) > 0 : false;
          return (
            <span key={i} className={`absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${k === 'alg'
              ? 'bg-zinc-400 dark:bg-zinc-500' : extra ? 'bg-amber-500 dark:bg-amber-400' : 'bg-sky-600 dark:bg-sky-400'}`}
              style={{ left: `${x(q.cubeTime)}%` }} />
          );
        })}
      </div>
      <div className="relative h-4 w-full font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400" aria-hidden>
        {ticks.map((sec) => (
          <span key={sec} className="absolute -translate-x-1/2" style={{ left: `${x(start + sec * 1000)}%` }}>{`${sec}s`}</span>
        ))}
      </div>
      <figcaption className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
        <Dot className="bg-sky-600 dark:bg-sky-400">{t('drills.auf.legend.auf')}</Dot>
        <Dot className="bg-amber-500 dark:bg-amber-400">{t('drills.auf.legend.extra')}</Dot>
        <Dot className="bg-zinc-400 dark:bg-zinc-500">{t('drills.auf.legend.alg')}</Dot>
        <Swatch className="bg-rose-500/15 dark:bg-rose-400/20">{t('drills.auf.legend.gap')}</Swatch>
      </figcaption>
    </figure>
  );
}

function Dot({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`size-2 rounded-full ${className}`} />
      {children}
    </span>
  );
}

/** The session's attempts: the quiz's time to answer (green right), the cube's stop before the AUF after (green clean). */
function SessionBars({ attempts }: { attempts: readonly AufAttempt[] }) {
  const { t } = useT();
  if (attempts[0]?.way === 'cube') {
    return (
      <DrillBars title={t('drills.auf.trend.gap')} total={AUF_SESSION} good={t('drills.auf.trend.clean')} bad={t('drills.auf.trend.notClean')}
        bars={attempts.map((a) => ({
          value: a.gapMs == null ? (a.solved ? 0 : null) : a.gapMs / 1000,
          good: a.correct,
          text: a.gapMs == null ? (a.solved ? '0' : '-') : formatSolveTime(a.gapMs),
        }))} />
    );
  }
  return (
    <DrillBars title={t('drills.auf.trend.quiz')} total={AUF_SESSION} good={t('drills.auf.trend.right')} bad={t('drills.auf.trend.wrong')}
      bars={attempts.map((a) => ({ value: a.answer === null ? null : a.ms / 1000, good: a.correct, text: a.answer === null ? '-' : formatSolveTime(a.ms, { recog: true }) }))} />
  );
}

function Summary({ session, onAgain }: { session: Session; onAgain: () => void }) {
  const { t } = useT();
  const attempts = session.attempts;
  const right = attempts.filter((a) => a.correct);
  const share = attempts.length ? Math.round((right.length / attempts.length) * 100) : 0;
  const cube = session.way === 'cube';
  const gaps = attempts.flatMap((a) => (a.gapMs == null ? [] : [a.gapMs]));
  const missed = [...new Set(attempts.filter((a) => !a.correct).map((a) => a.caseId))];
  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <DrillResultGuide summary={cube ? 'drillGuide.auf.result.clean' : 'drillGuide.auf.result.quiz'} rows={cube ? [
        ['Median gap', 'drillGuide.auf.medianGap'], ['Attempts', 'drillGuide.auf.count'], ['Hesitated', 'drillGuide.auf.missed'],
      ] : [
        ['Median', 'drillGuide.auf.median'], ['Questions', 'drillGuide.auf.count'], ['Missed', 'drillGuide.auf.missed'],
      ]} />
      <section data-ui="AufDrill.summary" className={`${CARD} mx-auto flex w-full max-w-md flex-col items-center gap-5 p-5 sm:p-6`}>
        <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{t('drills.sessionDone')}</h2>
        <Figures fill className="w-full">
          <Figure label={cube ? 'Clean' : 'Correct'} value={`${share}%`} />
          <Figure label={cube ? 'Median gap' : 'Median'} value={formatSolveTime(cube ? median(gaps) : median(right.map((a) => a.ms)), { recog: !cube })} />
          <Figure label={cube ? 'Attempts' : 'Questions'} value={attempts.length} />
        </Figures>
        <div className="w-full">
          <SessionBars attempts={attempts} />
        </div>
        {missed.length > 0 && (
          <CaseRow label={cube ? 'Hesitated' : 'Missed'}>
            {/* Each missed case leads to its page, to look at it again. */}
            {missed.map((id) => <LinkChip key={id} href={`/pll/${id}`}><span translate="no">{id}</span></LinkChip>)}
          </CaseRow>
        )}
        <button data-ui="AufDrill.again" type="button" onClick={onAgain} className={buttonClass('primary')}>{t('drills.twoSide.again')}</button>
      </section>
    </div>
  );
}
