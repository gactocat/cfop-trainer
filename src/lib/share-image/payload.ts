// What the app sends the server to draw a solve's share image (POST
// /api/share-image): only what the image shows, worked out on the device
// from the record (from-record.ts), so a guest's solve is drawn too and the
// server reads no database. The server checks every field against these
// shapes and limits before drawing (parseSharePayload); anything else is
// refused. Pure, shared by the app and the server.

import { LOCALES, type Locale } from '@/i18n/messages';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { CubeColour } from '@/lib/smart-cube/holding';

/** The image's size in pixels with stages: square, so X and Instagram show it whole. */
export const SHARE_IMAGE = { width: 1080, height: 1080 } as const;
/** A solve with no stages has less to show: 3:2, which X and Instagram show whole too. */
const SHARE_IMAGE_SHORT = { width: 1080, height: 720 } as const;
/** The backdrop round the card, in pixels. */
export const CARD_MARGIN = 64;
/** A share link's card (Open Graph, X's large card): 1.91:1, its backdrop narrower. */
export const LINK_IMAGE = { width: 1200, height: 630 } as const;
export const LINK_CARD_MARGIN = 36;

/** The image's size for `payload`. */
export const shareImageSize = (payload: Pick<SharePayload, 'stages'>) => (payload.stages.length > 0 ? SHARE_IMAGE : SHARE_IMAGE_SHORT);
/** Where the app is, as the image and the post's text give it: a link, so it reads as one. */
export const SITE = 'https://cfop.app';
/** The largest request the server reads, in bytes. */
export const SHARE_PAYLOAD_MAX = 16_384;

export const CUBE_COLOUR_LETTERS = { w: 'white', y: 'yellow', g: 'green', b: 'blue', r: 'red', o: 'orange' } as const satisfies Record<string, CubeColour>;
type ColourLetter = keyof typeof CUBE_COLOUR_LETTERS;

export interface ShareStage {
  stage: SolveStage;
  skipped: boolean;
  ms: number;
  recognitionMs: number;
  executionMs: number;
  moves: number;
  tps: number | null;
  /** Its moves, in the solver's notation. */
  notation: string;
  /** The OLL or PLL case met, as the app's lists name it (OLL 27, Ub Perm), or Skip. */
  case: string | null;
  /** The cross's colour, or an F2L slot's two. */
  colours: CubeColour[];
}

export interface SharePayload {
  v: 1;
  locale: Locale;
  /** The app's theme as the device shows it; dark when not sent (apps from before it). */
  theme: 'light' | 'dark';
  /** The time as measured, before a +2. */
  ms: number;
  penalty: 'plus2' | 'dnf' | null;
  /** When it was solved, on the device's clock: year, month (1-12), day, hour, minute. Not drawn now; kept for the apps that send it. */
  at: [number, number, number, number, number];
  /** Not drawn now; kept for the apps that send it. */
  timer: 'cube' | 'hand';
  moves: number | null;
  tps: number | null;
  inspectionMs: number | null;
  cross: CubeColour | null;
  scramble: string;
  /**
   * The scrambled cube's three faces in view, U, F and R as held for the
   * scramble, each row by row as seen (U from above with F nearest), one
   * colour letter (CUBE_COLOUR_LETTERS) a sticker; null when unknown.
   */
  cube: string | null;
  stages: ShareStage[];
}

const STAGES: readonly SolveStage[] = ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'layer1', 'layer2', 'oll', 'pll'];
/** The most stages a solve has: CFOP's seven (the layers are two in place of four pairs). */
const MOST_STAGES = 7;
const COLOURS = Object.values(CUBE_COLOUR_LETTERS) as CubeColour[];
const DAY_MS = 86_400_000;
/** Moves as written: letters, figures, primes, brackets and single spaces. */
const MOVES = /^[A-Za-z0-9'()]+(?: [A-Za-z0-9'()]+)*$|^$/;
const CASE = /^[A-Za-z0-9 ]{1,16}$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const moves = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && MOVES.test(v);

function parseStage(v: unknown): ShareStage | null {
  if (!isObject(v)) return null;
  const { stage, skipped, ms, recognitionMs, executionMs, moves: count, tps, notation, case: met, colours } = v;
  if (!STAGES.includes(stage as SolveStage) || typeof skipped !== 'boolean') return null;
  if (!num(ms, 0, DAY_MS) || !num(recognitionMs, 0, DAY_MS) || !num(executionMs, 0, DAY_MS)) return null;
  if (!int(count, 0, 1000) || !(tps === null || num(tps, 0, 1000)) || !moves(notation, 400)) return null;
  if (!(met === null || (typeof met === 'string' && CASE.test(met)))) return null;
  if (!Array.isArray(colours) || colours.length > 2 || !colours.every((c) => COLOURS.includes(c))) return null;
  return { stage: stage as SolveStage, skipped, ms, recognitionMs, executionMs, moves: count, tps, notation, case: met, colours };
}

/** The request's body as a payload, or null when anything in it is not as it should be. */
export function parseSharePayload(v: unknown): SharePayload | null {
  if (!isObject(v) || v.v !== 1) return null;
  const { locale, theme, ms, penalty, at, timer, moves: count, tps, inspectionMs, cross, scramble, cube, stages } = v;
  if (!LOCALES.includes(locale as Locale) || !num(ms, 0, DAY_MS)) return null;
  if (!(theme === undefined || theme === 'light' || theme === 'dark')) return null;
  if (!(penalty === null || penalty === 'plus2' || penalty === 'dnf') || !(timer === 'cube' || timer === 'hand')) return null;
  if (!Array.isArray(at) || at.length !== 5) return null;
  const [year, month, day, hour, minute] = at;
  if (!int(year, 2000, 9999) || !int(month, 1, 12) || !int(day, 1, 31) || !int(hour, 0, 23) || !int(minute, 0, 59)) return null;
  if (!(count === null || int(count, 0, 10_000)) || !(tps === null || num(tps, 0, 1000))) return null;
  if (!(inspectionMs === null || num(inspectionMs, 0, DAY_MS)) || !(cross === null || COLOURS.includes(cross as CubeColour))) return null;
  if (!moves(scramble, 200)) return null;
  if (!(cube === null || (typeof cube === 'string' && /^[wygbro]{27}$/.test(cube)))) return null;
  if (!Array.isArray(stages) || stages.length > MOST_STAGES) return null;
  const parsed = stages.map(parseStage);
  if (parsed.some((s) => s === null)) return null;
  return {
    v: 1, locale: locale as Locale, theme: theme ?? 'dark', ms, penalty, at: [year, month, day, hour, minute], timer,
    moves: count, tps, inspectionMs, cross: cross as CubeColour | null, scramble, cube, stages: parsed as ShareStage[],
  };
}

export const colourOfLetter = (letter: string): CubeColour => CUBE_COLOUR_LETTERS[letter as ColourLetter];
export const letterOfColour = (colour: CubeColour): string =>
  (Object.keys(CUBE_COLOUR_LETTERS) as ColourLetter[]).find((k) => CUBE_COLOUR_LETTERS[k] === colour)!;
