'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useReplaySeek } from '@/hooks/useReplaySeek';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import type { PracticeMove } from '@/lib/practice-replay';
import { runScale } from '@/lib/practice-runs';
import { useCubeSteps } from '../CubeSteps';
import type { ReplaySpeed } from '@/lib/replay-speed-store';
import type { StageFacts } from '@/lib/solve/record-facts';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { recogExec } from '@/lib/solve/recog-exec';
import { dayKey, type DayCount, type PeriodPoint } from '@/lib/solve/solve-analysis';
import type { StagePoint } from '@/lib/solve/stage-trend';
import type { SolveRecord } from '@/lib/solve/solve-record';
import type { TimerStage } from '@/lib/solve/solve-screen';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { DrillBars, Swatch, type DrillBar } from '../drills/DrillBars';
import { DrillTimeline } from '../drills/DrillCharts';
import { Figure, Figures } from '../Figure';
import type { Player } from '../PracticeResult';
import { PracticeRuns } from '../PracticeRuns';
import { ReplayClock } from '../ReplayClock';
import { ReplayControls, type ReplayState } from '../ReplayControls';
import type { CaseSummary } from '@/lib/solve/solve-analysis';
import { CaseRows } from '../CaseRows';
import { CasePart } from '../StatsCases';
import { SessionStats } from '../SessionStats';
import { AverageLine, JudgedTime, StageEvaluationContext } from '../SolveEvaluation';
import { DeleteRecord, RecordLine } from '../RecordLine';
import { FavoriteButton } from '../SolvePenalty';
import { SolveRow } from '../SolveRecords';
import { ShareButton } from '../SolveShare';
import { DnfButton, SolveFigures } from '../SolveScreens';
import { HintMark, RecogShare, SlipMark, SolveStages, StageBar } from '../SolveStages';
import { StageTrendChart } from '../StageTrend';
import { ActivityGrid, CrossChart, ProgressChart } from '../StatsCharts';
import { TimeRow } from '../TimeHistoryPanel';
import { TimerDigits } from '../TimerDigits';
import { NextAction, TimerFace, TimerProblem } from '../TimerFace';
import { CARD } from '../ui';
import { Still, useSay } from './frame';
import type { Specimens } from './parts';
import { ATTEMPTS, WIDE_ATTEMPTS, CUBE_ATTEMPT, CUBE_SOLVE, DNF_SOLVE, EVALUATION, HAND_ATTEMPT, HAND_SOLVE, PLUS2_SOLVE, REPLAY, STAGES, T_REPLAY } from './sample';

/** The timer's digits in one of their states; a press in the catalog starts nothing. */
function Face({ stage = 'rest', says, problem, ms = 0, dnf }: { stage?: TimerStage; says?: MessageKey; /** Why the smart cube is not connected. */ problem?: MessageKey; ms?: number; dnf?: boolean }) {
  const { t } = useT();
  return (
    <div className="tc-alone" data-stage={stage}>
      <TimerFace label={t(says ?? 'trainer.hold.aria')} onPress={() => {}}>
        <div className="tc-over" />
        <div className="tc-digits"><TimerDigits size="inherit" tone={stage === 'held' || stage === 'ready' ? stage : 'plain'} ms={ms} /></div>
        <div className="tc-line">{problem ? <TimerProblem text={t(problem)} /> : dnf ? <DnfButton onDnf={() => {}} /> : says && <NextAction touch={t(says)} />}</div>
      </TimerFace>
    </div>
  );
}
const Judged = ({ children }: { children: ReactNode }) => <StageEvaluationContext.Provider value={EVALUATION}>{children}</StageEvaluationContext.Provider>;
const List = ({ children }: { children: ReactNode }) => <ol className={`${CARD} w-full max-w-xl px-surface py-pair`}><Still>{children}</Still></ol>;
const SLOW: CaseSummary[] = [['OLL-53', 14, 3292, 912], ['OLL-18', 16, 3131, 818], ['OLL-27', 46, 1624, 383]].map(([id, count, ms, recognitionMs]) => (
  { id: String(id), count: Number(count), ms: Number(ms), recognitionMs: Number(recognitionMs), executionMs: Number(ms) - Number(recognitionMs) }));
const SlowCases = () => <CaseRows kind="oll" cases={SLOW} slowest={SLOW[0].ms} label="Slowest" hrefOf={(id) => `/stats/oll/solves?case=${id}`} />;
const Solve = ({ record }: { record: SolveRecord }) => <List><SolveRow record={record} href="/solve/cfop/records" /></List>;

const FEWEST: Partial<Record<SolveStage, number>> = Object.fromEntries(STAGES.map(({ stage, moves }, i) => [stage, Math.max(1, moves - (i % 3))]));
const HINTED: ReadonlySet<SolveStage> = new Set(STAGES.map(({ stage }) => stage));
function Stages({ hints = false, playing: first = null }: { hints?: boolean; playing?: SolveStage | null }) {
  const [current, setCurrent] = useState<SolveStage | null>(first);
  const [playing, setPlaying] = useState<SolveStage | null>(first);
  return (
    <div className="w-full max-w-xl">
      <SolveStages record={CUBE_SOLVE} current={current} onPick={setCurrent} playing={playing} onPlay={(stage) => { setCurrent(stage); setPlaying(playing === stage ? null : stage); }}
        {...(hints ? { optimal: HINTED, onOptimal: () => {}, optimalFewest: FEWEST } : {})} />
    </div>
  );
}

const SPLIT = recogExec(STAGES)!;

/** A replay's place, moved by pressing, dragging and stepping; it does not play (the cube does that on its screen). */
function usePlace(times: readonly number[], first: number) {
  const [step, setStep] = useState(first);
  const [speed, setSpeed] = useState<ReplaySpeed>(1);
  const seek = useReplaySeek({ times, step, live: null, pace: speed, lead: () => performance.now(), setLive: () => {}, place: setStep });
  const last = times.length - 1;
  const go = (to: number) => { if (to >= 0 && to <= last) { seek.held.set(null); setStep(to); } };
  return { step, last, go, seek, speed, setSpeed };
}
const SOLVE_TIMES = [0, ...REPLAY.moves.map((move) => move.t)];
function SolveLine() {
  const place = usePlace(SOLVE_TIMES, 24);
  const at = REPLAY.stages.findIndex((stage) => place.step < stage.to);
  const stages = REPLAY.stages;
  const now = at < 0 ? stages.length - 1 : at;
  const state: ReplayState = {
    ...place, live: false, toggle: () => {}, invite: false, stage: stages[now].stage, timed: true, pace: place.speed,
    prevStage: () => place.go(place.step > stages[now].from ? stages[now].from : stages[Math.max(0, now - 1)].from), nextStage: () => place.go(stages[now].to),
  };
  return <div className="w-full max-w-xl"><ReplayControls state={state} replay={REPLAY} leadMs={0} stages={STAGES} /></div>;
}
const T_START = runScale(T_REPLAY.moves).start;
const T_TIMES = [T_START, ...T_REPLAY.moves.map((move) => move.t)];
const T_MOVES = T_REPLAY.moves.map((move: PracticeMove) => move.play ?? move.move);
function PracticeLine() {
  const place = usePlace(T_TIMES, 6);
  const { guide } = useCubeSteps(T_REPLAY.points, T_MOVES);
  const player: Player = {
    ...place, replay: T_REPLAY, start: T_START, guide, live: false, origin: null, toggle: () => {}, invite: false, touched: true, pace: place.speed,
    clock: { kind: 'final' }, at: (step) => T_TIMES[step], current: place.step - 1,
  };
  return <div className="w-full max-w-md"><PracticeRuns player={player} practice="pll" /></div>;
}

const POINTS: PeriodPoint[] = [21.9, 21.2, 21.6, 20.4, 20.1, 20.6, 19.4, 19.7, 18.9, 18.3].map((mean, i) => ({ start: new Date(2026, 0, 5 + i * 7), count: 20 + i, mean: mean * 1000, best: (mean - 3.1) * 1000 }));
function Chart({ points }: { points: readonly PeriodPoint[] }) {
  return <div className="w-full max-w-2xl"><ProgressChart points={points} better="low" format={(ms) => formatSolveTime(ms, { average: true })} axis={(ms) => String(ms / 1000)} period="week" label="ao5" /></div>;
}
/** Weeks of a solve getting shorter, PLL the most, one week without a solve; `cut`: and one week far slower than the rest. */
function StageWeeks({ cut = false, weeks = 10 }: { cut?: boolean; weeks?: number }) {
  const points = Array.from({ length: weeks }, (_, i): StagePoint => {
    const slow = cut && i === 6 ? 3 : 1;
    const parts = [3900 - i * 60, 12600 - i * 190 + (i % 3) * 300, 3300 - i * 30, 4900 - i * 210].map((ms) => ms * slow);
    return { start: new Date(2026, 0, 4 + i * 7), count: cut && i === 6 ? 1 : 20 + i, parts, recognition: parts.map((ms, k) => ms * [0, 0.34, 0.3, 0.22][k]), total: parts.reduce((a, b) => a + b, 0) };
  }).filter((_, i) => i !== 3);
  return <div className="w-full max-w-2xl"><StageTrendChart stages={['cross', 'f2l1', 'oll', 'pll']} points={points} period="week" label="CFOP" /></div>;
}
/** Crosses of 5 to 11 moves, slower with more of them, and a stop in one of nine. */
function Crosses({ count }: { count: number }) {
  const made = Array.from({ length: count }, (_, i): StageFacts => {
    const moves = 5 + ((i * 5) % 4) + (i % 7 === 3 ? 3 : 0);
    const ms = moves * 620 + ((i * 7919) % 1801) + (i % 9 === 4 ? 3400 : 0);
    return { stage: 'cross', ms, recognitionMs: 0, executionMs: ms, moves, tps: null, skipped: false, skip: false };
  });
  const mean = (of: (s: StageFacts) => number) => made.reduce((sum, s) => sum + of(s), 0) / count;
  const [ms, moves] = [mean((s) => s.ms), mean((s) => s.moves)];
  return <div className="w-full max-w-2xl"><CrossChart made={made} means={{ ms, moves }} /></div>;
}
const TODAY = new Date(2026, 0, 15);
const DAYS: ReadonlyMap<string, DayCount> = new Map(Array.from({ length: 120 }, (_, i) => {
  const count = [0, 3, 12, 0, 26, 7, 41][(i * 5 + (i % 4)) % 7];
  return [dayKey(new Date(2026, 0, 15 - i)), { solves: count, practice: i % 3 ? 0 : count }] as const;
}));
const NO_DAYS: ReadonlyMap<string, DayCount> = new Map();

function Bars() {
  const say = useSay();
  const bars: DrillBar[] = [1.4, 2.1, 1.2, null, 1.6].map((value) => ({ value, good: value !== null && value < 1.8, text: value === null ? '-' : value.toFixed(2) }));
  return <div className="w-full max-w-md"><DrillBars title="Time (s)" bars={bars} total={6} good={say(['正解', 'Right'])} bad={say(['不正解', 'Wrong'])} /></div>;
}
function Line() {
  const say = useSay();
  const { moves, reading } = useMemo(() => {
    const at = [0, 420, 830, 1240, 2900, 3310, 3700, 4150, 4600].map((start, i) => ({ at: start, end: start + 90, first: i, last: i }));
    return { moves: at, reading: { ms: 4690, moveCount: at.length, tps: 1.9, stops: [{ from: 1330, to: 2900 }], longestGapMs: 1570 } };
  }, []);
  return <div className="w-full max-w-md space-y-item"><DrillTimeline moves={moves} reading={reading} /><Swatch className="bg-rose-500 dark:bg-rose-400">{say(['止まった所', 'A stop'])}</Swatch></div>;
}

function Labelled() {
  const { t } = useT();
  return <Figures><Figure label={t('solve.moves')} value="58" /><Figure label="TPS" value="3.55" /><Figure label="ao5" value="19.12" /></Figures>;
}

export const RECORDS: Specimens<'records', ReactNode> = {
  'timer-digits': {
    plain: <TimerDigits ms={0} />, held: <TimerDigits ms={0} tone="held" />, ready: <TimerDigits ms={0} tone="ready" />,
    dnf: <TimerDigits text="DNF" />, plus2: <TimerDigits ms={21_250} suffix="+" />, minutes: <TimerDigits ms={83_450} />, md: <TimerDigits ms={18_300} size="md" />, replay: <ReplayClock ms={18_300} />,
  },
  'timer-face': {
    rest: <Face says="timer.hold" />, held: <Face stage="held" />, ready: <Face stage="ready" says="timer.release" />, timing: <Face stage="timing" ms={18_300} />,
    cube: <Face stage="armed" says="timer.turn" />, 'cube-timing': <Face stage="timing" ms={18_300} dnf />, problem: <Face says="timer.hold" problem="smartCube.problem.lost" />,
  },
  'judged-time': {
    best: <div className="flex text-[4rem] sm:text-[6rem]"><JudgedTime judgement={EVALUATION.time} fresh={false}><TimerDigits ms={18_300} size="inherit" /></JudgedTime></div>,
    averages: <AverageLine ao5={{ ms: 19_840, best: false, previous: 19_120 }} ao12={EVALUATION.ao12} />, 'averages-best': <AverageLine ao5={EVALUATION.ao5} ao12={EVALUATION.ao12} />,
  },
  figures: {
    plain: <Labelled />, fill: <div className="w-full max-w-xl"><Figures fill><Figure label="ao5" value="19.12" /><Figure label="ao12" value="20.03" /></Figures></div>,
    solve: <div className="w-full max-w-xl"><SolveFigures record={CUBE_SOLVE} /></div>, best: <div className="w-full max-w-xl"><Judged><SolveFigures record={CUBE_SOLVE} /></Judged></div>,
  },
  'record-row': {
    cube: <Solve record={CUBE_SOLVE} />, hand: <Solve record={HAND_SOLVE} />, plus2: <Solve record={PLUS2_SOLVE} />, dnf: <Solve record={DNF_SOLVE} />,
    part: <List><SolveRow record={CUBE_SOLVE} href="/solve/cfop/records" part={<CasePart stage={{ ...STAGES.find((s) => s.stage === 'oll')!, skip: false }} />} /></List>,
    practice: <List><TimeRow attempt={HAND_ATTEMPT} named={false} href="/pll/T" practice="pll" /></List>, 'practice-cube': <List><TimeRow attempt={CUBE_ATTEMPT} named href="/pll/T" practice="pll" /></List>,
  },
  'case-rows': {
    wide: <div className={`${CARD} w-full max-w-xl p-surface`}><Still><SlowCases /></Still></div>,
    narrow: <div className={`${CARD} w-[16.5rem] p-surface`}><Still><SlowCases /></Still></div>,
  },
  'record-line': {
    hand: <Still><RecordLine at={HAND_SOLVE.recordedAt} by="hand" star={<FavoriteButton record={HAND_SOLVE} />} share={<ShareButton record={HAND_SOLVE} from="record" />} remove={<DeleteRecord what="solve" onDelete={() => {}} />} /></Still>,
    cube: <Still><RecordLine at={CUBE_SOLVE.recordedAt} by="cube" star={<FavoriteButton record={CUBE_SOLVE} />} share={<ShareButton record={CUBE_SOLVE} from="record" />} remove={<DeleteRecord what="solve" onDelete={() => {}} />} /></Still>,
    practice: <Still><RecordLine at={HAND_SOLVE.recordedAt} by="hand" share={<ShareButton record={HAND_SOLVE} from="record" />} remove={<DeleteRecord what="time" onDelete={() => {}} />} /></Still>,
  },
  stages: { normal: <Stages />, hints: <Stages hints />, playing: <Stages playing="f2l2" />, judged: <Judged><Stages /></Judged> },
  'stage-bar': { normal: <StageBar stages={STAGES} className="w-full max-w-xl" />, dnf: <StageBar stages={STAGES.slice(0, 4)} of={CUBE_SOLVE.ms} className="w-full max-w-xl" /> },
  'recog-share': { normal: <RecogShare split={SPLIT} />, low: <RecogShare split={SPLIT} low={EVALUATION.recogShare} /> },
  'hint-mark': {
    hint: <HintMark fewer={3} waiting={false} label="3" onClick={() => {}} />, done: <HintMark fewer={0} waiting={false} label="0" onClick={() => {}} />, unknown: <HintMark fewer={null} waiting={false} label="?" onClick={() => {}} />,
    waiting: <HintMark fewer={null} waiting label="..." onClick={() => {}} />,
  },
  'slip-mark': { normal: <SlipMark /> },
  timeline: { solve: <SolveLine />, practice: <PracticeLine /> },
  'cross-chart': { normal: <Crosses count={90} />, many: <Crosses count={3000} />, few: <Crosses count={3} /> },
  'progress-chart': { normal: <Chart points={POINTS} />, few: <Chart points={POINTS.slice(0, 2)} /> },
  'stage-trend': { normal: <StageWeeks />, cut: <StageWeeks cut />, few: <StageWeeks weeks={2} /> },
  activity: { normal: <div className="w-full"><ActivityGrid days={DAYS} today={TODAY} /></div>, empty: <div className="w-full"><ActivityGrid days={NO_DAYS} today={TODAY} /></div> },
  session: { normal: <div className="w-full max-w-xl"><SessionStats results={ATTEMPTS} /></div>, 'wide-values': <div className="w-full max-w-xl"><SessionStats results={WIDE_ATTEMPTS} /></div>, empty: <div className="w-full max-w-xl"><SessionStats results={[]} /></div> },
  'drill-bars': { bars: <Bars />, timeline: <Line /> },
};
