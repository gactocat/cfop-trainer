// The drills' settings and attempts, kept on this device only (never the
// account, never mixed with the solves' records): the drills are a
// developer-mode sample for now. Developer mode's "Reset everything" clears
// it with the other `cfop:` keys.

import { DEFAULT_REPS, isRepCount, type RepCount } from '@/lib/drills/alg-reps';
import type { AufAsk, AufTurn } from '@/lib/drills/auf-predict';
import { DEFAULT_PLAN_LIMIT, type ColourSet, type CrossShape, type NeutralWay, type PlanLimit } from '@/lib/drills/cross-drill';
import { clampTempo, DEFAULT_TEMPO, type LookaheadMode } from '@/lib/drills/lookahead';
import { CUBE_COLOURS, type CubeColour } from '@/lib/smart-cube/holding';
import { isF2LSlotPlace, type F2LSlotPlace } from '@/lib/f2l-slot';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { PLL_IDS, type PllId } from '@/types/pll';

export const DRILLS_KEY = 'cfop:drills:v1';
/** Attempts kept per drill, newest last. */
const KEEP = 500;

export interface LookaheadAttempt {
  id: string;
  session: string;
  at: string;
  mode: LookaheadMode;
  /** Metronome only. */
  bpm?: number;
  ms: number;
  moveCount: number;
  tps: number;
  stops: number;
  longestGapMs: number;
  /** Metronome only: share of moves on a beat (0 to 1) and beats with none. */
  onBeatShare?: number;
  missed?: number;
  passed?: boolean;
}

export type TwoSideWay = 'quiz' | 'cube';

export interface TwoSideAttempt {
  id: string;
  session: string;
  at: string;
  way: TwoSideWay;
  caseId: PllId;
  /** The case answered (or turned), null when skipped or not read. */
  answer: PllId | null;
  correct: boolean;
  /** Shown (or the setup done) to the answer (or the first turn), ms. */
  ms: number;
}

export type AufWay = 'quiz' | 'cube';

export interface AufAttempt {
  id: string;
  session: string;
  at: string;
  way: AufWay;
  caseId: PllId;
  /** Quiz: which AUF was asked, the one picked (null when skipped). */
  ask?: AufAsk;
  answer?: AufTurn | null;
  /** Quiz: picked right. Cube: solved with no extra quarter on either AUF. */
  correct: boolean;
  /** Quiz: shown to answered. Cube: first turn to last. Ms. */
  ms: number;
  /** Cube: quarters made over those needed, before and after the algorithm. */
  preExtra?: number;
  postExtra?: number;
  /** Cube: the algorithm's last turn to the AUF's first, ms. */
  gapMs?: number | null;
  solved?: boolean;
  /** Cube: the algorithm turned, when read (the starred one or a preset). */
  algorithm?: string | null;
}

export type RepSet = 'pll' | 'oll' | 'f2l';
export type RepWay = 'cube' | 'timer';
/** How the algorithm is picked: at random from the list's selection, its slowest case, or one case chosen. */
export type RepPick = 'random' | 'slow' | 'case';

export interface RepAttempt {
  id: string;
  session: string;
  at: string;
  way: RepWay;
  set: RepSet;
  caseId: string;
  algorithm: string;
  reps: number;
  /** First move to last (or the timer's time), ms. */
  ms: number;
  /** Per repetition, ms: the timer's time divided by them; on a cube, each one's own, null for one with a mistake. */
  repMs: (number | null)[];
  /** Cube: stops in the repetitions without a mistake, the longest and the move it came before (0-based). */
  stops?: number;
  longestStopMs?: number | null;
  longestBefore?: number | null;
  tps?: number | null;
  broken?: number;
}

/** The cross drills: planning blind, and colour neutrality. */
export type CrossDrill = 'plan' | 'neutral';

export interface CrossAttempt {
  id: string;
  session: string;
  at: string;
  drill: CrossDrill;
  shape: CrossShape;
  /** Colour neutrality only. */
  set?: ColourSet;
  way?: NeutralWay;
  /** Timed on a smart cube, or by hand (and said solved or not). */
  by: 'cube' | 'hand';
  /** The colour given; choosing, the colour solved (null when none was). */
  colour: CubeColour | null;
  solved: boolean;
  /** Made on the way and broken (smart cube). */
  broke?: boolean;
  /** Broken: the move it was first made on. */
  madeAt?: number;
  /** Smart cube: the moves turned. */
  moves?: number;
  /** The fewest moves for `colour`'s shape. */
  fewest?: number;
  /** The fewest of any colour allowed (colour neutrality). */
  best?: number;
  /** The inspection: the cube ready (or the inspection started) to the first turn (or the timer started), ms. */
  planMs: number | null;
  /** The first turn (or the timer started) to the shape done or the attempt ended, ms. */
  execMs: number;
}

export type SlotsWay = 'cube' | 'timer';

export interface SlotAttempt {
  id: string;
  session: string;
  at: string;
  way: SlotsWay;
  caseId: F2LId;
  /** The slot it was set up in. */
  place: F2LSlotPlace;
  /** The pair went there (a timer's attempt always counts as right). */
  correct: boolean;
  /** The other slot the pair went into instead. */
  wrongPlace?: F2LSlotPlace;
  /** First move to the last (cube), or start to stop (timer), ms. */
  ms: number;
  /** Smart cube only. */
  recogMs?: number;
  moveCount?: number;
  stops?: number;
  longestGapMs?: number;
  /** Whole-cube turns read from the gyro; null when the cube sent none. */
  regrips?: number | null;
}

export interface DrillSettings {
  lookaheadMode: LookaheadMode;
  bpm: number;
  /** iOS app: the beat as a tap too. */
  beatHaptic: boolean;
  twoSideWay: TwoSideWay;
  /** Only the cases picked for PLL's Random. */
  twoSideSelected: boolean;
  aufWay: AufWay;
  aufAsk: AufAsk;
  /** Only the cases picked for PLL's Random. */
  aufSelected: boolean;
  repSet: RepSet;
  repPick: RepPick;
  /** The case chosen (repPick 'case'), of `repSet`. */
  repCase: string | null;
  repCount: RepCount;
  repWay: RepWay;
  /** Cross planning: the inspection's limit, the fewest shown while planning, the shape. */
  crossLimit: PlanLimit;
  crossTarget: boolean;
  crossShape: CrossShape;
  /** Colour neutrality: the colours, and a colour given or chosen. */
  neutralSet: ColourSet;
  neutralWay: NeutralWay;
  slotsWay: SlotsWay;
  /** The cases picked for F2L's Random, or one case. */
  slotsSet: 'selected' | 'one';
  slotsCase: F2LId;
}

export interface DrillData {
  settings: DrillSettings;
  lookahead: LookaheadAttempt[];
  twoSide: TwoSideAttempt[];
  auf: AufAttempt[];
  reps: RepAttempt[];
  cross: CrossAttempt[];
  slots: SlotAttempt[];
}

const DEFAULT_SETTINGS: DrillSettings = {
  lookaheadMode: 'metronome', bpm: DEFAULT_TEMPO, beatHaptic: false, twoSideWay: 'quiz', twoSideSelected: false,
  aufWay: 'quiz', aufAsk: 'post', aufSelected: false, repSet: 'pll', repPick: 'random', repCase: null, repCount: DEFAULT_REPS, repWay: 'timer',
  crossLimit: DEFAULT_PLAN_LIMIT, crossTarget: false, crossShape: 'cross', neutralSet: 'all', neutralWay: 'given',
  slotsWay: 'timer', slotsSet: 'one', slotsCase: 'F2L-1',
};
const EMPTY: DrillData = { settings: DEFAULT_SETTINGS, lookahead: [], twoSide: [], auf: [], reps: [], cross: [], slots: [] };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isPll = (v: unknown): v is PllId => PLL_IDS.includes(v as PllId);
const isF2L = (v: unknown): v is F2LId => F2L_IDS.includes(v as F2LId);

function normalize(raw: unknown): DrillData {
  if (!isObject(raw)) return EMPTY;
  const s = isObject(raw.settings) ? raw.settings : {};
  const settings: DrillSettings = {
    lookaheadMode: s.lookaheadMode === 'flow' ? 'flow' : 'metronome',
    bpm: typeof s.bpm === 'number' && Number.isFinite(s.bpm) ? clampTempo(s.bpm) : DEFAULT_TEMPO,
    beatHaptic: s.beatHaptic === true,
    twoSideWay: s.twoSideWay === 'cube' ? 'cube' : 'quiz',
    twoSideSelected: s.twoSideSelected === true,
    aufWay: s.aufWay === 'cube' ? 'cube' : 'quiz',
    aufAsk: s.aufAsk === 'pre' ? 'pre' : 'post',
    aufSelected: s.aufSelected === true,
    repSet: s.repSet === 'oll' || s.repSet === 'f2l' ? s.repSet : 'pll',
    repPick: s.repPick === 'slow' || s.repPick === 'case' ? s.repPick : 'random',
    repCase: typeof s.repCase === 'string' ? s.repCase : null,
    repCount: isRepCount(s.repCount) ? s.repCount : DEFAULT_REPS,
    repWay: s.repWay === 'cube' ? 'cube' : 'timer',
    crossLimit: s.crossLimit === 0 ? 0 : DEFAULT_PLAN_LIMIT,
    crossTarget: s.crossTarget === true,
    crossShape: s.crossShape === 'xcross' ? 'xcross' : 'cross',
    neutralSet: s.neutralSet === 'one' || s.neutralSet === 'pair' ? s.neutralSet : 'all',
    neutralWay: s.neutralWay === 'choose' ? 'choose' : 'given',
    slotsWay: s.slotsWay === 'cube' ? 'cube' : 'timer',
    slotsSet: s.slotsSet === 'selected' ? 'selected' : 'one',
    slotsCase: isF2L(s.slotsCase) ? s.slotsCase : DEFAULT_SETTINGS.slotsCase,
  };
  const lookahead = Array.isArray(raw.lookahead)
    ? raw.lookahead.filter((a): a is LookaheadAttempt => isObject(a) && typeof a.id === 'string' && typeof a.ms === 'number') : [];
  const twoSide = Array.isArray(raw.twoSide)
    ? raw.twoSide.filter((a): a is TwoSideAttempt => isObject(a) && typeof a.id === 'string' && isPll(a.caseId) && (a.answer === null || isPll(a.answer))) : [];
  const auf = Array.isArray(raw.auf)
    ? raw.auf.filter((a): a is AufAttempt => isObject(a) && typeof a.id === 'string' && isPll(a.caseId) && typeof a.ms === 'number') : [];
  const reps = Array.isArray(raw.reps)
    ? raw.reps.filter((a): a is RepAttempt => isObject(a) && typeof a.id === 'string' && typeof a.algorithm === 'string' && typeof a.ms === 'number' && Array.isArray(a.repMs)) : [];
  const cross = Array.isArray(raw.cross)
    ? raw.cross.filter((a): a is CrossAttempt => isObject(a) && typeof a.id === 'string' && (a.drill === 'plan' || a.drill === 'neutral')
      && typeof a.execMs === 'number' && (a.colour === null || CUBE_COLOURS.includes(a.colour as CubeColour))) : [];
  const slots = Array.isArray(raw.slots)
    ? raw.slots.filter((a): a is SlotAttempt => isObject(a) && typeof a.id === 'string' && typeof a.ms === 'number' && isF2L(a.caseId) && isF2LSlotPlace(a.place)) : [];
  return { settings, lookahead, twoSide, auf, reps, cross, slots };
}

let cached: DrillData | null = null;
const listeners = new Set<() => void>();

export function getSnapshot(): DrillData {
  if (typeof window === 'undefined') return EMPTY;
  if (cached === null) {
    try {
      const raw = window.localStorage.getItem(DRILLS_KEY);
      cached = normalize(raw === null ? null : JSON.parse(raw));
    } catch {
      cached = EMPTY;
    }
  }
  return cached;
}
export const getServerSnapshot = (): DrillData => EMPTY;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function save(next: DrillData) {
  cached = next;
  try { window.localStorage.setItem(DRILLS_KEY, JSON.stringify(next)); } catch { /* kept for this page */ }
  listeners.forEach((listener) => listener());
}

export const setDrillSettings = (patch: Partial<DrillSettings>) => {
  const data = getSnapshot();
  save({ ...data, settings: normalize({ ...data, settings: { ...data.settings, ...patch } }).settings });
};

export const addLookaheadAttempt = (attempt: LookaheadAttempt) => {
  const data = getSnapshot();
  save({ ...data, lookahead: [...data.lookahead, attempt].slice(-KEEP) });
};

export const addTwoSideAttempt = (attempt: TwoSideAttempt) => {
  const data = getSnapshot();
  save({ ...data, twoSide: [...data.twoSide, attempt].slice(-KEEP) });
};

export const addAufAttempt = (attempt: AufAttempt) => {
  const data = getSnapshot();
  save({ ...data, auf: [...data.auf, attempt].slice(-KEEP) });
};

export const addRepAttempt = (attempt: RepAttempt) => {
  const data = getSnapshot();
  save({ ...data, reps: [...data.reps, attempt].slice(-KEEP) });
};

export const addCrossAttempt = (attempt: CrossAttempt) => {
  const data = getSnapshot();
  save({ ...data, cross: [...data.cross, attempt].slice(-KEEP) });
};

export const addSlotAttempt = (attempt: SlotAttempt) => {
  const data = getSnapshot();
  save({ ...data, slots: [...data.slots, attempt].slice(-KEEP) });
};

export const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
