// A solve's share image's payload (payload.ts), from its record on the
// device: what its result shows, worked out here as the screens work it out
// (the stages, the cases met, the slots' colours, the cube as scrambled),
// so the server only draws. Pure.

import type { Locale } from '@/i18n/messages';
import { getOLLDefinition } from '@/data/oll-definitions';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import { FACES, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { facelets, solveTps } from '@/lib/solve/cfop-split';
import { recordLastLayerCases } from '@/lib/solve/last-layer-case';
import { modeMoveCount, modeRecordStages, readModeRecord, recordScrambled } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { recordStageColours } from '@/lib/solve/stage-colours';
import { letterOfColour, type SharePayload } from './payload';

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
  const stickers = facelets(state);
  const toCube = ([x, y, z]: Vec): Vec => {
    const [r, u, f] = [DIRECTION[frame.R], DIRECTION[frame.U], DIRECTION[frame.F]];
    return [0, 1, 2].map((i) => x * r[i] + y * u[i] + z * f[i]) as unknown as Vec;
  };
  return (['U', 'F', 'R'] as const).flatMap((held) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => {
    const index = FACELET_AT.get(key(frame[held], toCube(PLACE[held](r, c))))!;
    return letterOfColour(FACE_COLOUR[stickers[index]]);
  }))).join('');
}

export function sharePayload(record: SolveRecord, fallback: Frame, locale: Locale, theme: SharePayload['theme']): SharePayload {
  const at = new Date(record.recordedAt);
  const moves = modeMoveCount(record);
  const reading = readModeRecord(record);
  const scrambled = recordScrambled(record, fallback);
  const cases = recordLastLayerCases(record);
  const colours = recordStageColours(record);
  const stages = (modeRecordStages(record) ?? []).map((stage) => {
    const met = stage.stage === 'oll' || stage.stage === 'pll' ? cases[stage.stage] : undefined;
    const name = !met ? null
      : 'skip' in met ? 'Skip'
        : met.stage === 'oll' ? getOLLDefinition(met.id)?.name ?? null : PLL_DEFINITIONS[met.id].name;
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
      colours: [...(colours[stage.stage] ?? [])],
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
