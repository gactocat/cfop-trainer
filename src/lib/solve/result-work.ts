// What a solve's first result works out once and later results find made
// (docs/solve.md, The first result): the algorithms its cases are named by,
// the figures of the older solves it is judged against, and the language's
// dates. Here as small steps, so they can be made ahead (prepare-result.ts).
//
// Every step fills what the result itself reads and fills, each part keyed by
// what it is of (an algorithm, a record), so a result that comes before the
// last step makes the rest, and gives the same answer either way. Pure.

import { colourFace, CUBE_COLOURS, type CubeColour } from '@/lib/smart-cube/holding';
import type { Face } from '@/lib/smart-cube/cube-state';
import { DEFAULT_MODE_CROSS, SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { readAhead, readForEvaluation } from '@/lib/solve/solve-evaluation';
import { casesPrepared, prepareCases, type CaseKind } from '@/lib/solve/stage-case';

export interface ResultNeeds {
  mode: SolveMode;
  /** The kind's solves as shown, newest first: what the result is judged against. */
  history: readonly SolveRecord[];
  /** The language's tag dates are written in. */
  intl: string;
}

/** How many of the latest solves say which cross to expect. */
const LATEST = 20;

const dated = new Set<string>();

/** The kinds of cases a mode's result names. */
const caseKinds = (mode: SolveMode): CaseKind[] => {
  const { stages } = SOLVE_MODE[mode];
  return [...(stages.includes('oll') ? ['ll' as const] : []), ...(stages.includes('f2l1') ? ['f2l' as const] : [])];
};

/**
 * The crosses to expect, the likeliest first: the one an F2L or last-layer
 * scramble leaves; else any, those of the latest solves first, then white.
 */
function crossesFor({ mode, history }: ResultNeeds): Face[] {
  if (SOLVE_MODE[mode].setsCross) return [colourFace(DEFAULT_MODE_CROSS)];
  const seen = new Map<Face, number>();
  for (const { split } of history.slice(0, LATEST)) if (split) seen.set(split.cross, (seen.get(split.cross) ?? 0) + 1);
  const usual = [...seen].sort(([, a], [, b]) => b - a).map(([face]) => face);
  const colours: CubeColour[] = [DEFAULT_MODE_CROSS, ...CUBE_COLOURS];
  return [...new Set([...usual, ...colours.map(colourFace)])];
}

/**
 * The work left before a result finds everything made, a step for each
 * `next()`, what is likeliest to be needed first. Nothing when all is made.
 */
export function* resultWork(needs: ResultNeeds): Generator<void> {
  const { mode, history, intl } = needs;
  if (!dated.has(intl)) {
    // The first date of a language loads its words and patterns; the ones after it are quick.
    new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
    dated.add(intl);
    yield;
  }
  const kinds = caseKinds(mode);
  const [likeliest, ...others] = crossesFor(needs);
  for (const kind of kinds) yield* prepareCases(likeliest, kind);
  for (const record of history) {
    if (readForEvaluation(record)) continue;
    readAhead(record);
    yield;
  }
  for (const cross of others) for (const kind of kinds) yield* prepareCases(cross, kind);
}

/** What is not made yet: the language's date, crosses whose cases are not all ready, older solves not read. */
export function resultWorkLeft(needs: ResultNeeds): { date: boolean; crosses: Face[]; solves: number } {
  const kinds = caseKinds(needs.mode);
  return {
    date: !dated.has(needs.intl),
    crosses: crossesFor(needs).filter((cross) => kinds.some((kind) => !casesPrepared(cross, kind))),
    solves: needs.history.filter((record) => !readForEvaluation(record)).length,
  };
}
