// The catalog's sample data, made up and the same on every visit: a solve as
// its link writes it (scripts/evaluation-solves.mjs made it, nobody's), and
// attempts, algorithms and labels written here. Nothing of it is saved.
import type { CaseLabel } from '@/lib/case-labels';
import { LEARNED, LEARNING } from '@/lib/case-labels';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import type { CaseAttempt } from '@/hooks/useCaseAttempts';
import { invertAlg } from '@/lib/invert-alg';
import type { PracticeResult } from '@/lib/practice-log';
import { exampleCubeSolve, practiceReplay, type PracticeReplay } from '@/lib/practice-replay';
import { modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import type { SolveEvaluation } from '@/lib/solve/solve-evaluation';
import { decodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import type { CubeHolding } from '@/lib/smart-cube/holding';

/** A CFOP solve of 18.30 s on a smart cube. */
const SOLVE = 'ASBLfIwtSQIhtuGoc46I5awJYIoGBBNpNkDTLZTjiMGUtZXTNWvbFjA2KSVZmFsIRsva8r7MDL6TQEzZZKRUjJEYszhSyqWVM2wW220zy_Cu2T5eWZk3Zsbe2pL2YmwdsbqlxKS67A1rt47ENW55QA';
export const SCRAMBLE = "U2 B2 D2 F2 U' F2 D F2 U' F' D' L D' L' F L B' F D' R' B2";
const AT = '2026-01-15T10:30:00.000Z';

const id = (name: string) => `catalog-${name}`;

export const CUBE_SOLVE: SolveRecord = { ...decodeSolveLink(SOLVE)!, id: id('cube'), recordedAt: AT, inspectionMs: 12_400 };
export const HAND_SOLVE: SolveRecord = { id: id('hand'), version: 1, event: 'cfop', recordedAt: AT, scramble: SCRAMBLE, ms: 21_480, timer: 'hand', inspectionMs: 9_100 };
export const PLUS2_SOLVE: SolveRecord = { ...HAND_SOLVE, id: id('plus2'), ms: 19_250, penalty: 'plus2', favorite: true };
export const DNF_SOLVE: SolveRecord = { ...CUBE_SOLVE, id: id('dnf'), penalty: 'dnf' };

export const STAGES = modeRecordStages(CUBE_SOLVE)!;
export const REPLAY = recordReplay(CUBE_SOLVE)!;

/** What the judged specimens say of the solve. */
export const EVALUATION: SolveEvaluation = {
  time: { look: 'best', rank: 1, of: 50 }, recogShare: { rank: 2, of: 50 },
  stages: [
    { stage: 'cross', measure: 'time', tone: 'good', end: 'fastest', best: true, rank: 1, of: 50 },
    { stage: 'f2l2', measure: 'tps', tone: 'good', end: 'highest', rank: 3, of: 50 },
    { stage: 'oll', measure: 'time', tone: 'bad', end: 'slowest', rank: 2, of: 50 },
  ],
  ao5: { ms: 19_120, best: true, previous: 19_840 }, ao12: { ms: 20_030, best: false, previous: 19_900 },
  moves: { previous: 58 }, tps: { previous: 3.4 },
};

const HOLDING: CubeHolding = 'yellow-blue';
export const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const T_CUBE = exampleCubeSolve({ holding: HOLDING, setup: invertAlg(T_PERM), solution: T_PERM, recognitionMs: 640, pace: { move: 105, pauses: { 5: 260, 9: 420 } } })!;
const T_RECOGNITION_MS = T_CUBE.recognitionMs ?? 0;
const T_SECONDS = (T_RECOGNITION_MS + T_CUBE.executionMs) / 1000;
export const T_REPLAY: PracticeReplay = practiceReplay({ holding: HOLDING, solution: T_PERM, seconds: T_SECONDS, recognitionMs: T_CUBE.recognitionMs, cube: T_CUBE })!;

const algorithm = (name: string, moves: string, more: Partial<CaseAlgorithm> = {}): CaseAlgorithm => ({
  id: name, auf: 'U0', algorithm: moves, times: [], isStarred: false, createdAt: AT, updatedAt: AT, ...more,
});
const times = (...seconds: number[]) => seconds.map((s, i) => ({ id: `t${i}`, seconds: s, recordedAt: AT }));
export const STARRED_ALGORITHM = algorithm('starred', T_PERM, { isStarred: true, times: times(1.62, 1.75, 1.58, 1.9, 1.71) });
export const PLAIN_ALGORITHM = algorithm('plain', "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'", { auf: 'U' });
export const LONG_ALGORITHM = algorithm('long', "(R U R' U') (R' F R2 U' R' U' R U R' F') y2 (R U R' U') (R' F R2 U' R' U' R U R' F') (U2) x R2' D2 R U R' D2 R U' R x'");

export const HAND_ATTEMPT: CaseAttempt = { time: { id: 'a', seconds: 1.62, recordedAt: AT }, record: STARRED_ALGORITHM, cube: null };
export const CUBE_ATTEMPT: CaseAttempt = { time: { id: 'b', seconds: T_SECONDS, recordedAt: AT }, record: PLAIN_ALGORITHM, cube: { ...T_CUBE, turns: T_CUBE.turns.map(({ face, amount, cubeTime }) => ({ face, amount, t: cubeTime - T_CUBE.turns[0].cubeTime })) } };

export const ATTEMPTS: PracticeResult[] = ([['T', 'T Perm', 1.92, 610], ['Ua', 'Ua Perm', 1.48, 720], ['T', 'T Perm', 1.75, 540], ['Y', 'Y Perm', 2.31, 980], ['Ua', 'Ua Perm', 1.55, 690]] as const)
  .map(([caseId, name, seconds, recognitionMs], i) => ({ key: i + 1, caseId, name, solution: T_PERM, seconds, recognitionMs, moveCount: 14, tps: 14 / seconds, at: i, cube: null }));

/** The widest a session's table gets: 10 s and more to recognise and to solve, over 100 moves, the longest names. */
export const WIDE_ATTEMPTS: PracticeResult[] = ([['Gb', 'Gb Perm', 23.456, 12_345, 104], ['OLL-57', 'OLL 57', 21.098, 10_987, 105], ['Gb', 'Gb Perm', 20.864, 11_029, 107], ['OLL-57', 'OLL 57', 28.888, 14_444, 118], ['F2L-41', 'F2L 41', 10.248, 10_248, 105]] as const)
  .map(([caseId, name, seconds, recognitionMs, moveCount], i) => ({ key: i + 1, caseId, name, solution: T_PERM, seconds, recognitionMs, moveCount, tps: moveCount / 10.24, at: i, cube: null }));

/** The lists' labels with cases in them, one the user's own. */
export const LABELS: readonly CaseLabel[] = [
  { id: LEARNING, kind: 'status', name: 'Learning', ids: ['T', 'Y', 'F'], color: 'violet', icon: 'book' },
  { id: LEARNED, kind: 'status', name: 'Learned', ids: ['Ua', 'Ub', 'H', 'Z', 'T'], color: 'cyan', icon: 'cap' },
  { id: '2look-pll', kind: 'fixed', name: '2-Look PLL', ids: ['Ua', 'Ub', 'H', 'Z', 'T', 'Y'], color: null, icon: 'steps' },
  { id: 'own', kind: 'own', name: '片手', ids: ['T', 'Ja'], color: 'pink', icon: 'bolt' },
  { id: 'long', kind: 'own', name: '次の大会までにもう一度見直しておきたいケース', ids: ['Na', 'Nb'], color: 'olive', icon: 'flame' },
  { id: 'empty', kind: 'own', name: '苦手', ids: [], color: 'cyan', icon: 'eye' },
];
