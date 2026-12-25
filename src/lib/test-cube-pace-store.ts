// The developer cube's CFOP pace: each stage's TPS and recognition, kept on
// this device only (developer mode's "Reset everything" clears it with the
// rest of the `cfop:` keys). The defaults make the solve it made before
// stages had their own pace: 6 TPS, half a second before each stage after
// the cross. `human` mixes in a person's unevenness and wasted moves
// (cfop-solver.ts), off by default. `method` makes the first two layers pair
// by pair (F2L, the default) or a layer at a time (LBL, M2L), or solves with
// Roux, whose stages take CFOP's paces in order (FB the cross's, and so on).

import {
  HUMAN_LEVELS, PACE_STAGES, TWO_LAYER_METHODS, type CfopPace, type HumanLevel, type PaceStage, type StagePace,
} from '@/lib/solver/cfop-solver';

export type TestCubePace = CfopPace & { human: HumanLevel; method: TestCubeMethod };

/** How the developer cube solves: CFOP with its first two layers one of three ways, or Roux. */
export const TEST_CUBE_METHODS = [...TWO_LAYER_METHODS, 'roux'] as const;
export type TestCubeMethod = (typeof TEST_CUBE_METHODS)[number];

export const TEST_CUBE_PACE_KEY = 'cfop:test-cube-pace:v1';

const pace = (cross: StagePace, f2l: StagePace, oll: StagePace, pll: StagePace): CfopPace => ({ cross, f2l, oll, pll });

/** Typical paces, one tap each. */
export const PACE_PRESETS = {
  default: pace({ tps: 6, recogMs: 0 }, { tps: 6, recogMs: 500 }, { tps: 6, recogMs: 500 }, { tps: 6, recogMs: 500 }),
  beginner: pace({ tps: 2, recogMs: 0 }, { tps: 2.5, recogMs: 2000 }, { tps: 3, recogMs: 1500 }, { tps: 3, recogMs: 1500 }),
  intermediate: pace({ tps: 4, recogMs: 0 }, { tps: 4.5, recogMs: 1000 }, { tps: 6, recogMs: 800 }, { tps: 6, recogMs: 800 }),
  fast: pace({ tps: 8, recogMs: 0 }, { tps: 9, recogMs: 300 }, { tps: 11, recogMs: 300 }, { tps: 12, recogMs: 300 }),
} as const satisfies Record<string, CfopPace>;
export type PacePreset = keyof typeof PACE_PRESETS;

export const TPS_RANGE = { min: 0.5, max: 20 };
export const RECOG_RANGE_MS = { min: 0, max: 10_000 };

const clamp = (n: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, n));

const DEFAULT: TestCubePace = { ...PACE_PRESETS.default, human: 'off', method: 'f2l' };

function normalize(value: unknown): TestCubePace {
  const fallback = PACE_PRESETS.default;
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<PaceStage, Partial<StagePace>>> & { human?: unknown; method?: unknown };
  const human = HUMAN_LEVELS.find((level) => level === stored.human) ?? 'off';
  const method = TEST_CUBE_METHODS.find((m) => m === stored.method) ?? 'f2l';
  const stages = Object.fromEntries(PACE_STAGES.map((stage) => {
    const { tps, recogMs } = stored[stage] ?? {};
    return [stage, {
      tps: typeof tps === 'number' && Number.isFinite(tps) ? clamp(tps, TPS_RANGE) : fallback[stage].tps,
      recogMs: typeof recogMs === 'number' && Number.isFinite(recogMs) ? clamp(Math.round(recogMs), RECOG_RANGE_MS) : fallback[stage].recogMs,
    }];
  })) as CfopPace;
  return { ...stages, human, method };
}

let cached: TestCubePace | null = null;
const listeners = new Set<() => void>();

function read(): TestCubePace {
  try {
    const raw = window.localStorage.getItem(TEST_CUBE_PACE_KEY);
    return normalize(raw === null ? null : JSON.parse(raw));
  } catch {
    return DEFAULT;
  }
}

export function getSnapshot(): TestCubePace {
  if (typeof window === 'undefined') return DEFAULT;
  cached ??= read();
  return cached;
}
export const getServerSnapshot = (): TestCubePace => DEFAULT;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function save(next: TestCubePace) {
  cached = normalize(next);
  try { window.localStorage.setItem(TEST_CUBE_PACE_KEY, JSON.stringify(cached)); } catch { /* kept for this page */ }
  listeners.forEach((listener) => listener());
}

/** Set one stage's TPS or recognition. */
export function setStagePace(stage: PaceStage, patch: Partial<StagePace>) {
  const current = getSnapshot();
  save({ ...current, [stage]: { ...current[stage], ...patch } });
}

export const applyPacePreset = (preset: PacePreset) => save({ ...PACE_PRESETS[preset], human: getSnapshot().human, method: getSnapshot().method });

/** Set how the cube solves. */
export const setTestCubeMethod = (method: TestCubeMethod) => save({ ...getSnapshot(), method });

/** Set how human-like the solve is. */
export const setHumanLevel = (human: HumanLevel) => save({ ...getSnapshot(), human });

/** The preset the pace is now, or null when it is set by hand. */
export function presetOf(value: CfopPace): PacePreset | null {
  return (Object.keys(PACE_PRESETS) as PacePreset[]).find((name) => PACE_STAGES.every((stage) =>
    PACE_PRESETS[name][stage].tps === value[stage].tps && PACE_PRESETS[name][stage].recogMs === value[stage].recogMs)) ?? null;
}
