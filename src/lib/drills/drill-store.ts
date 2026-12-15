// The drills' settings and attempts, kept on this device only (never the
// account, never mixed with the solves' records): the drills are a
// developer-mode sample for now. Developer mode's "Reset everything" clears
// it with the other `cfop:` keys.

import { clampTempo, DEFAULT_TEMPO, type LookaheadMode } from '@/lib/drills/lookahead';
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

export interface DrillSettings {
  lookaheadMode: LookaheadMode;
  bpm: number;
  /** iOS app: the beat as a tap too. */
  beatHaptic: boolean;
  twoSideWay: TwoSideWay;
  /** Only the cases picked for PLL's Random. */
  twoSideSelected: boolean;
}

export interface DrillData {
  settings: DrillSettings;
  lookahead: LookaheadAttempt[];
  twoSide: TwoSideAttempt[];
}

const DEFAULT_SETTINGS: DrillSettings = { lookaheadMode: 'metronome', bpm: DEFAULT_TEMPO, beatHaptic: false, twoSideWay: 'quiz', twoSideSelected: false };
const EMPTY: DrillData = { settings: DEFAULT_SETTINGS, lookahead: [], twoSide: [] };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isPll = (v: unknown): v is PllId => PLL_IDS.includes(v as PllId);

function normalize(raw: unknown): DrillData {
  if (!isObject(raw)) return EMPTY;
  const s = isObject(raw.settings) ? raw.settings : {};
  const settings: DrillSettings = {
    lookaheadMode: s.lookaheadMode === 'flow' ? 'flow' : 'metronome',
    bpm: typeof s.bpm === 'number' && Number.isFinite(s.bpm) ? clampTempo(s.bpm) : DEFAULT_TEMPO,
    beatHaptic: s.beatHaptic === true,
    twoSideWay: s.twoSideWay === 'cube' ? 'cube' : 'quiz',
    twoSideSelected: s.twoSideSelected === true,
  };
  const lookahead = Array.isArray(raw.lookahead)
    ? raw.lookahead.filter((a): a is LookaheadAttempt => isObject(a) && typeof a.id === 'string' && typeof a.ms === 'number') : [];
  const twoSide = Array.isArray(raw.twoSide)
    ? raw.twoSide.filter((a): a is TwoSideAttempt => isObject(a) && typeof a.id === 'string' && isPll(a.caseId) && (a.answer === null || isPll(a.answer))) : [];
  return { settings, lookahead, twoSide };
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

export const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
