// The developer cube's CFOP pace: each stage's TPS and recognition, kept on
// this device only (developer mode's "Reset everything" clears it with the
// rest of the `cfop:` keys). The defaults make the solve it made before
// stages had their own pace: 6 TPS, half a second before each stage after
// the cross.

import { PACE_STAGES, type CfopPace, type PaceStage, type StagePace } from '@/lib/solver/cfop-solver';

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

function normalize(value: unknown): CfopPace {
  const fallback = PACE_PRESETS.default;
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<PaceStage, Partial<StagePace>>>;
  return Object.fromEntries(PACE_STAGES.map((stage) => {
    const { tps, recogMs } = stored[stage] ?? {};
    return [stage, {
      tps: typeof tps === 'number' && Number.isFinite(tps) ? clamp(tps, TPS_RANGE) : fallback[stage].tps,
      recogMs: typeof recogMs === 'number' && Number.isFinite(recogMs) ? clamp(Math.round(recogMs), RECOG_RANGE_MS) : fallback[stage].recogMs,
    }];
  })) as CfopPace;
}

let cached: CfopPace | null = null;
const listeners = new Set<() => void>();

function read(): CfopPace {
  try {
    const raw = window.localStorage.getItem(TEST_CUBE_PACE_KEY);
    return normalize(raw === null ? null : JSON.parse(raw));
  } catch {
    return PACE_PRESETS.default;
  }
}

export function getSnapshot(): CfopPace {
  if (typeof window === 'undefined') return PACE_PRESETS.default;
  cached ??= read();
  return cached;
}
export const getServerSnapshot = (): CfopPace => PACE_PRESETS.default;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function save(next: CfopPace) {
  cached = normalize(next);
  try { window.localStorage.setItem(TEST_CUBE_PACE_KEY, JSON.stringify(cached)); } catch { /* kept for this page */ }
  listeners.forEach((listener) => listener());
}

/** Set one stage's TPS or recognition. */
export function setStagePace(stage: PaceStage, patch: Partial<StagePace>) {
  const current = getSnapshot();
  save({ ...current, [stage]: { ...current[stage], ...patch } });
}

export const applyPacePreset = (preset: PacePreset) => save(PACE_PRESETS[preset]);

/** The preset the pace is now, or null when it is set by hand. */
export function presetOf(value: CfopPace): PacePreset | null {
  return (Object.keys(PACE_PRESETS) as PacePreset[]).find((name) => PACE_STAGES.every((stage) =>
    PACE_PRESETS[name][stage].tps === value[stage].tps && PACE_PRESETS[name][stage].recogMs === value[stage].recogMs)) ?? null;
}
