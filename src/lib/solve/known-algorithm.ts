// Whether a stage's turns were one of a list of last-layer algorithms, such
// as a case's presets.
//
// They were when the stage's turns, after turns of one face (or slices on
// one axis) in a row are joined and those that add up to nothing dropped
// (so a slip never stops a match), are the algorithm's turns with
// an AUF before and after left out, as made with the cube held any way
// about its cross's axis (the algorithm done from another side: y2 reads
// R as L). Rotations and wide turns are compared as the cube's faces
// turned, so `r` matches `L` and `M` matches `R L'`.

import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { withoutOuterRotations } from '@/lib/cube-rotation';
import type { Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, turnedDown, type Frame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { OPPOSITE } from '@/lib/solve/cfop-split';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';

export type LastLayerStage = 'oll' | 'pll';

interface Turn { face: Face; amount: number }

const mod4 = (n: number) => ((n % 4) + 4) % 4;
const AXIS: Record<Face, number> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
/** The side faces round each face's axis, in order round it. */
const AROUND: Record<number, Face[]> = { 0: ['F', 'R', 'B', 'L'], 1: ['U', 'F', 'D', 'B'], 2: ['U', 'R', 'D', 'L'] };

/** Turns of one axis in a row as one group of how far each of its faces turned (top or U, R, F first). */
interface Group { axis: number; amounts: [number, number] }
const FIRST: Record<number, Face> = { 0: 'U', 1: 'R', 2: 'F' };

/** Turns joined a group an axis, those that add up to nothing dropped. */
export function groups(turns: readonly Turn[]): Group[] {
  const out: Group[] = [];
  for (const { face, amount } of turns) {
    const axis = AXIS[face];
    let last = out[out.length - 1];
    if (!last || last.axis !== axis) out.push((last = { axis, amounts: [0, 0] }));
    const k = face === FIRST[axis] ? 0 : 1;
    last.amounts[k] = mod4(last.amounts[k] + amount);
    if (last.amounts[0] === 0 && last.amounts[1] === 0) out.pop();
  }
  return out;
}

/** The groups without the turns of `top` they begin and end with (the AUFs). */
function withoutAufs(list: Group[], top: Face): string {
  const axis = AXIS[top];
  const k = top === FIRST[axis] ? 0 : 1;
  const trim = (g: Group | undefined) => {
    if (!g || g.axis !== axis) return g;
    const amounts: [number, number] = [...g.amounts];
    amounts[k] = 0;
    return amounts[0] === 0 && amounts[1] === 0 ? undefined : { axis, amounts };
  };
  const kept: (Group | undefined)[] = [...list];
  kept[0] = trim(kept[0]);
  kept[kept.length - 1] = trim(kept[kept.length - 1]);
  return kept.filter((g): g is Group => !!g).map((g) => `${g.axis}:${g.amounts.join(',')}`).join(' ');
}

/**
 * The case's preset algorithm the stage's turns (cube faces, from the
 * cube held as `frame`) were, for the case `id` with the cross on cube
 * face `cross`; null for none. `also` are tried before the presets (an
 * algorithm of the user's own).
 */
export function matchedAlgorithm(turns: readonly Turn[], frame: Frame, cross: Face, stage: LastLayerStage, id: string, also: readonly string[] = []): string | null {
  return matchedOf(turns, frame, cross, [...also, ...((stage === 'oll' ? OLL_PRESET_ALGORITHMS[id as OLLId] : PRESET_ALGORITHMS[id as PllId]) ?? [])]);
}

/** The first of `algs` (written with the cross at the bottom) the turns were; null for none. */
export function matchedOf(turns: readonly Turn[], frame: Frame, cross: Face, algs: readonly string[]): string | null {
  const top = OPPOSITE[cross];
  const own = withoutAufs(groups(turns), top);
  if (!own) return null;
  // The presets are written with the cross at the bottom.
  const down = turnedDown(frame, FACE_COLOUR[cross]).frame;
  const side = AROUND[AXIS[cross]];
  for (const alg of algs) {
    const plan = planSetup(withoutOuterRotations(alg), down);
    if (!plan) continue;
    const made = plan.steps.flatMap((step) => (Object.entries(step.turns) as [Face, number][]).map(([face, amount]) => ({ face, amount })));
    // Made from each side: the side faces turned round the cross's axis.
    for (let shift = 0; shift < 4; shift++) {
      const turned = made.map(({ face, amount }) => {
        const at = side.indexOf(face);
        return { face: at < 0 ? face : side[(at + shift) % 4], amount };
      });
      if (withoutAufs(groups(turned), top) === own) return alg;
    }
  }
  return null;
}
