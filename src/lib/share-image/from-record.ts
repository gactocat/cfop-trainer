// A solve's share image's payload (payload.ts), from its record on the
// device: what its result shows, worked out here as the screens work it out
// (the stages, the cases met, the slots' colours, the cube as scrambled),
// so the server only draws. Pure.

import type { Locale } from '@/i18n/messages';
import { FACES, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { facelets, solveTps } from '@/lib/solve/cfop-split';
import { isCaseStage, recordStageCases, recordStuckPairs, stageCaseName, STUCK } from '@/lib/solve/stage-case';
import { modeMoveCount, modeRecordStages, readModeRecord, recordScrambled } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { recordStageColours } from '@/lib/solve/stage-colours';
import { linkSolution } from '@/lib/practice-link';
import { movePauses, pauseLevel, type PracticeReplay } from '@/lib/practice-replay';
import { letterOfColour, type PracticeSharePayload, type SharePayload } from './payload';

type Vec = readonly [number, number, number];

const DIRECTION: Record<Face, Vec> = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };

/** Where a sticker of a face sits, its row and column as Kociemba's facelets number them (U seen from above with B at the top; R, F, L, B with U up; D with F at the top). */
const PLACE: Record<Face, (r: number, c: number) => Vec> = {
  U: (r, c) => [c - 1, 1, r - 1],
  R: (r, c) => [1, 1 - r, 1 - c],
  F: (r, c) => [c - 1, 1 - r, 1],
  D: (r, c) => [c - 1, -1, 1 - r],
  L: (r, c) => [-1, 1 - r, c - 1],
  B: (r, c) => [1 - c, 1 - r, -1],
};

const key = (face: Face, [x, y, z]: Vec) => `${face}${x},${y},${z}`;
const FACELET_AT = new Map(FACES.flatMap((face, f) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [key(face, PLACE[face](r, c)), f * 9 + r * 3 + c] as const))));

/**
 * The faces in view (U, F, R as held in `frame`), each row by row as the
 * payload has them, as colour letters: each place on the held cube taken
 * to the cube's own (white U, green F) to read its sticker.
 */
export function viewedStickers(state: CubeState, frame: Frame): string {
  return (['U', 'F', 'R'] as const).map((held) => heldFace(state, frame, held)).join('');
}

/** A face as held in `frame` (`held`, the face's place in the hand), row by row as PLACE reads it, as colour letters. */
function heldFace(state: CubeState, frame: Frame, held: Face): string {
  const stickers = facelets(state);
  const toCube = ([x, y, z]: Vec): Vec => {
    const [r, u, f] = [DIRECTION[frame.R], DIRECTION[frame.U], DIRECTION[frame.F]];
    return [0, 1, 2].map((i) => x * r[i] + y * u[i] + z * f[i]) as unknown as Vec;
  };
  return [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => {
    const index = FACELET_AT.get(key(frame[held], toCube(PLACE[held](r, c))))!;
    return letterOfColour(FACE_COLOUR[stickers[index]]);
  })).join('');
}

/**
 * A practice case as its list draws it (PracticeSharePayload.figure), from
 * the case's cube held as practised: PLL in full colour and OLL with only
 * the top colour's stickers, the last layer from above with the top row of
 * each side; F2L the cube's top, front and right with the last layer's
 * pieces grey.
 */
export function practiceFigure(practice: 'pll' | 'oll' | 'f2l', state: CubeState, frame: Frame): string {
  const faces = Object.fromEntries((['U', 'D', 'R', 'L', 'F', 'B'] as const).map((f) => [f, heldFace(state, frame, f)])) as Record<Face, string>;
  const top = letterOfColour(FACE_COLOUR[frame.U]);
  if (practice === 'f2l') {
    // Each held sticker's piece, by where it sits: a piece with the top colour on it is the last layer's, grey.
    const at = new Map<string, string[]>();
    for (const face of ['U', 'D', 'R', 'L', 'F', 'B'] as const) {
      [0, 1, 2].forEach((r) => [0, 1, 2].forEach((c) => {
        const k = PLACE[face](r, c).join(',');
        at.set(k, [...(at.get(k) ?? []), faces[face][r * 3 + c]]);
      }));
    }
    const shown = (face: Face) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => {
      const letter = faces[face][r * 3 + c];
      const piece = at.get(PLACE[face](r, c).join(','))!;
      return piece.length > 1 && piece.includes(top) ? 'x' : letter;
    })).join('');
    return shown('U') + shown('F') + shown('R');
  }
  const keep = (letter: string) => (practice === 'oll' && letter !== top ? 'x' : letter);
  // Each side's top row as seen facing it: PLACE reads R, F, L and B left to right with U up.
  const rows = (['F', 'R', 'B', 'L'] as const).map((f) => faces[f].slice(0, 3)).join('');
  return [...faces.U + rows].map(keep).join('');
}

export function sharePayload(record: SolveRecord, fallback: Frame, locale: Locale, theme: SharePayload['theme']): SharePayload {
  const at = new Date(record.recordedAt);
  const moves = modeMoveCount(record);
  const reading = readModeRecord(record);
  const scrambled = recordScrambled(record, fallback);
  const cases = recordStageCases(record);
  const stuck = recordStuckPairs(record);
  const colours = recordStageColours(record);
  const stages = (modeRecordStages(record) ?? []).map((stage) => {
    const met = isCaseStage(stage.stage) ? cases[stage.stage] : undefined;
    // A pair with no case (a piece in another slot) is Stuck, as the app's table has it.
    const name = !met ? (stuck.has(stage.stage) ? STUCK : null) : 'skip' in met ? 'Skip' : stageCaseName(met);
    return {
      stage: stage.stage,
      skipped: stage.skipped,
      ms: stage.ms,
      recognitionMs: stage.recognitionMs,
      executionMs: stage.executionMs,
      moves: stage.moves,
      tps: stage.tps,
      notation: stage.notation,
      case: name,
      // An F2L pair's slot only; the cross's colour is the figures' (`cross`).
      colours: stage.stage.startsWith('f2l') ? [...(colours[stage.stage] ?? [])] : [],
    };
  });
  return {
    v: 1,
    locale,
    theme,
    ms: record.ms,
    penalty: record.penalty ?? null,
    at: [at.getFullYear(), at.getMonth() + 1, at.getDate(), at.getHours(), at.getMinutes()],
    timer: record.timer,
    moves: moves ?? null,
    tps: moves === undefined ? null : solveTps(moves, record.ms),
    inspectionMs: record.inspectionMs ?? null,
    cross: record.event === 'll' || !reading ? null : FACE_COLOUR[reading.split.cross],
    scramble: record.scramble,
    cube: scrambled ? viewedStickers(scrambled.state, scrambled.frame) : null,
    stages,
  };
}

/** A practice attempt's share image's payload, from its result as the screen shows it. */
export function practiceSharePayload(attempt: {
  practice: PracticeSharePayload['practice'];
  name: string;
  solution: string;
  ms: number;
  recognitionMs: number | null;
  moveCount: number | null;
  tps: number | null;
  replay: PracticeReplay;
}, locale: Locale, theme: PracticeSharePayload['theme']): PracticeSharePayload {
  const { replay } = attempt;
  const pauses = movePauses(replay);
  const longest = Math.max(1, ...replay.moves.map((m) => m.dt));
  const start = replay.points[0];
  return {
    v: 1, kind: 'practice', locale, theme, practice: attempt.practice, name: attempt.name, algorithm: linkSolution(attempt.solution),
    ms: attempt.ms, recognitionMs: attempt.recognitionMs, moves: attempt.moveCount, tps: attempt.tps,
    figure: practiceFigure(attempt.practice, start.state, start.frame),
    sequence: replay.moves.slice(0, 64).map((m, i) => ({
      move: m.move, extra: m.extra, pause: pauseLevel(pauses[i]), shade: replay.timed ? Math.round((m.dt / longest) * 100) / 100 : null,
      at: replay.timed ? Math.round(m.t) : null,
    })),
  };
}
