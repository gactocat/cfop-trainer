import { getF2LDefinition } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { getPllDefinition, getPllPermutation } from '@/data/pll-definitions';
import { apply as applyAlg, solved, type Vec } from '@/lib/flat-cube';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// What a case is, read from its definition: the facts every language's
// caption of it is written from (i18n/case-captions.ts).

/** What a PLL moves: the lengths of its cycles, pieces left in place out ([2, 2]: two pairs swapped; [3]: three cycled). */
export interface PllShape { practice: 'pll'; corners: number[]; edges: number[] }

/** What an OLL starts from: the top's oriented edges, and how many corners are left to orient. */
export interface OllShape { practice: 'oll'; edges: 'cross' | 'none' | 'line' | 'l'; corners: number }

/** Where an F2L case's corner and edge are; each piece's own state is null where it does not say anything. */
export interface F2lShape {
  practice: 'f2l';
  corner: 'top' | 'slot';
  edge: 'top' | 'slot';
  /** Where the corner's white faces. */
  white: 'up' | 'side' | 'down';
  /** The edge is in the slot the wrong way round. */
  flipped: boolean;
  /** Both in the top layer: side by side, ready to be paired, or apart. */
  pair: 'connected' | 'easy' | 'apart' | null;
}

export type CaseShape = PllShape | OllShape | F2lShape;

/** The lengths of a permutation's cycles, fixed pieces left out. */
function cycles(at: number[]): number[] {
  const seen = new Set<number>();
  const lengths: number[] = [];
  at.forEach((_, start) => {
    let length = 0;
    for (let i = start; !seen.has(i); i = at[i]) { seen.add(i); length += 1; }
    if (length > 1) lengths.push(length);
  });
  return lengths;
}

// The case as its flat drawing reads it (lib/flat-cube.ts): the stickers
// after its setup from a solved cube, in the same order as solved().
const UP: Vec = [0, 1, 0];
const same = (a: Vec, b: Vec) => a.every((v, i) => v === b[i]);
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const negate = (v: Vec): Vec => [-v[0], -v[1], -v[2]];

function ollShape(setup: string): OllShape {
  const top = applyAlg(solved(), setup).filter((st) => same(st.normal, UP));
  const oriented = (corner: boolean) => top.filter((st) => (st.pos[0] !== 0 && st.pos[2] !== 0) === corner && !(st.pos[0] === 0 && st.pos[2] === 0) && st.face === 'U');
  const edges = oriented(false);
  return {
    practice: 'oll',
    corners: 4 - oriented(true).length,
    edges: edges.length === 4 ? 'cross' : edges.length === 0 ? 'none'
      : edges[0].pos[0] * edges[1].pos[0] + edges[0].pos[2] * edges[1].pos[2] === -1 ? 'line' : 'l',
  };
}

/** From the case's setup, in the front-right slot. */
function f2lShape(setup: string, category: string): F2lShape {
  const home = solved();
  const after = applyAlg(home, setup);
  const at = (pos: Vec, face: string) => after[home.findIndex((st) => same(st.pos, pos) && st.face === face)];
  // The cube's down and front, from its centres (an r or M in the setup moves them).
  const down = at([0, -1, 0], 'D').normal;
  const front = at([0, 0, 1], 'F').normal;
  const white = at([1, -1, 1], 'D');
  const edge = at([1, 0, 1], 'F');
  const cornerUp = dot(white.pos, down) === -1;
  const edgeUp = dot(edge.pos, down) === -1;
  return {
    practice: 'f2l',
    corner: cornerUp ? 'top' : 'slot',
    edge: edgeUp ? 'top' : 'slot',
    white: same(white.normal, negate(down)) ? 'up' : same(white.normal, down) ? 'down' : 'side',
    flipped: !edgeUp && !same(edge.normal, front),
    pair: !cornerUp || !edgeUp ? null : category === 'connected' || category === 'easy' ? category : 'apart',
  };
}

export function caseShape(practice: Practice, caseId: string): CaseShape | null {
  if (practice === 'pll') {
    if (!getPllDefinition(caseId as PllId)) return null;
    const { cornerAt, edgeAt } = getPllPermutation(caseId as PllId);
    return { practice, corners: cycles(cornerAt), edges: cycles(edgeAt) };
  }
  if (practice === 'oll') {
    const def = getOLLDefinition(caseId as OLLId);
    return def ? ollShape(def.setupAlg) : null;
  }
  const def = getF2LDefinition(caseId as F2LId);
  return def ? f2lShape(def.setupAlg, def.category) : null;
}
