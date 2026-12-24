// A solve's share link (https://cfop.app/s?d=<data>): the solve itself,
// packed into the link, so whoever opens it sees the solve without any
// database. Only what its result shows goes in: no id, account, date, star
// or smart cube. Bits, most significant first, then base64url without
// padding; the layout of each version is in docs/solve.md. Reading checks
// every length, range and the turns against the stages they claim, so a
// broken or forged link is refused rather than drawn. Pure, shared by the
// app and the server (the link's card); see scripts/verify-solve-link.mts.
//
// A solve with holds (holds.ts) is written as version 2 (its first 8 bits
// 4, as 2 and 3 are a practice attempt's): version 1's fields, its times to
// the millisecond (a change of holding joins a turn by a few of them), then
// the holds. Every other solve is written as version 1, as before.

import { FACES } from '@/lib/smart-cube/cube-state';
import { colourFrame, CUBE_COLOURS, CUBE_HOLDINGS, fitsTop, holdingColours, holdingFrame, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { MAX_HOLDS, parseHolds, planHolds, type Hold } from '@/lib/smart-cube/holds';
import { cfopMoveCount, type CfopSplit, type TimedTurn } from '@/lib/solve/cfop-split';
import { splitMode } from '@/lib/solve/mode-record';
import { replayRecord, sameEnds, SOLVE_EVENTS, type SolveRecord } from '@/lib/solve/solve-record';

/** The link's page, and the query key holding the solve. */
export const SOLVE_LINK_PATH = '/s';
export const SOLVE_LINK_PARAM = 'd';
/** The format written now; reading knows every version up to it. */
export const SOLVE_LINK_VERSION = 1;
/** The first 8 bits of version 2, a solve with holds. */
export const SOLVE_LINK_HOLDS_VERSION = 4;
/** Version 2's times are kept to this. */
const HOLDS_TICK_MS = 1;
/** The longest data read, in characters (about 1,500 turns). */
export const SOLVE_LINK_MAX = 4096;
export const MAX_TURNS = 2000;
const MAX_SCRAMBLE_MOVES = 64;
const MAX_SCRAMBLE_TEXT = 200;
export const DAY_MS = 86_400_000;
/** Turn times are kept to this. */
export const TICK_MS = 10;
/** The id and date a solve read from a link carries (neither is shown). */
export const SHARED_ID = 'shared';
const SHARED_AT = new Date(0).toISOString();

/** What a link keeps of a record. */
type Shared = Pick<SolveRecord, 'event' | 'timer' | 'ms' | 'penalty' | 'inspectionMs' | 'scramble' | 'holding' | 'scrambleHolding' | 'crossColour' | 'turns' | 'split' | 'holds'>;

// --- Bits

export class Writer {
  private bits: number[] = [];
  put(value: number, width: number) {
    for (let i = width - 1; i >= 0; i--) this.bits.push(Math.floor(value / 2 ** i) % 2);
  }
  /** Exp-Golomb with `k` low bits: small values short, any value possible. */
  eg(value: number, k: number) {
    const v = Math.floor(value / 2 ** k) + 1;
    const width = Math.floor(Math.log2(v)) + 1;
    this.put(0, width - 1);
    this.put(v, width);
    this.put(value % 2 ** k, k);
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((bit, i) => { if (bit) out[i >> 3] |= 0x80 >> (i & 7); });
    return out;
  }
}

export class Reader {
  private at = 0;
  private readonly data: Uint8Array;
  constructor(data: Uint8Array) { this.data = data; }
  private bit(): number {
    if (this.at >= this.data.length * 8) throw new Error('short');
    const bit = (this.data[this.at >> 3] >> (7 - (this.at & 7))) & 1;
    this.at++;
    return bit;
  }
  get(width: number): number {
    let value = 0;
    for (let i = 0; i < width; i++) value = value * 2 + this.bit();
    return value;
  }
  /** An Exp-Golomb value no more than `max`. */
  eg(k: number, max: number): number {
    let zeros = 0;
    while (this.bit() === 0) if (++zeros > 40) throw new Error('long');
    const value = (2 ** zeros + this.get(zeros) - 1) * 2 ** k + this.get(k);
    if (value > max) throw new Error('range');
    return value;
  }
  /** Only the zeros that fill the last byte are left. */
  done(): boolean {
    const left = this.data.length * 8 - this.at;
    if (left >= 8) return false;
    for (let i = 0; i < left; i++) if (this.bit()) return false;
    return true;
  }
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let c = 0; c < chars; c++) out += ALPHABET[(n >> (18 - 6 * c)) & 63];
  }
  return out;
}

export function fromBase64Url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (const char of text) {
    const v = ALPHABET.indexOf(char);
    if (v < 0) return null;
    buffer = ((buffer << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
    }
  }
  // The bits under the last byte are zeros, so one text is one link.
  if (buffer & ((1 << bits) - 1)) return null;
  return out;
}

// --- Fields

/** The 24 ways to hold a cube, by top and front colour. */
export const HOLDINGS: readonly ColourHolding[] = CUBE_COLOURS.flatMap((top) => CUBE_COLOURS.filter((front) => fitsTop(top, front)).map((front) => ({ top, front })));
export const holdingIndex = (h: ColourHolding) => HOLDINGS.findIndex((o) => o.top === h.top && o.front === h.front);

/** The 18 face moves as a scramble writes them. */
const SCRAMBLE_MOVES = FACES.flatMap((face) => ['', '2', "'"].map((suffix) => `${face}${suffix}`));
const SCRAMBLE_TEXT = /^[A-Za-z0-9'()]+(?: [A-Za-z0-9'()]+)*$/;
const PENALTIES = [undefined, 'plus2', 'dnf'] as const;

/** A scramble of face moves, no face twice in a row, as move indices; null otherwise. */
function packedScramble(scramble: string): number[] | null {
  const tokens = scramble.split(' ');
  const indices = tokens.map((t) => SCRAMBLE_MOVES.indexOf(t));
  if (tokens.length > MAX_SCRAMBLE_MOVES || indices.some((i) => i < 0)) return null;
  if (indices.some((m, i) => i > 0 && Math.floor(m / 3) === Math.floor(indices[i - 1] / 3))) return null;
  return indices;
}

export function writeScramble(w: Writer, scramble: string) {
  const packed = packedScramble(scramble);
  w.put(packed ? 0 : 1, 1);
  if (packed) {
    w.eg(packed.length, 4);
    packed.forEach((m, i) => {
      if (i === 0) return w.put(m, 5);
      // Not the face before: one of the 15 others.
      const before = Math.floor(packed[i - 1] / 3);
      w.put(m - (Math.floor(m / 3) > before ? 3 : 0), 4);
    });
  } else {
    w.eg(scramble.length, 5);
    for (const char of scramble) w.put(char.charCodeAt(0), 7);
  }
}

export function readScramble(r: Reader): string {
  if (r.get(1) === 0) {
    const count = r.eg(4, MAX_SCRAMBLE_MOVES);
    const moves: number[] = [];
    for (let i = 0; i < count; i++) {
      if (i === 0) {
        const m = r.get(5);
        if (m >= SCRAMBLE_MOVES.length) throw new Error('move');
        moves.push(m);
        continue;
      }
      const m = r.get(4);
      if (m >= 15) throw new Error('move');
      const before = Math.floor(moves[i - 1] / 3);
      moves.push(m + (Math.floor(m / 3) >= before ? 3 : 0));
    }
    return moves.map((m) => SCRAMBLE_MOVES[m]).join(' ');
  }
  const length = r.eg(5, MAX_SCRAMBLE_TEXT);
  let text = '';
  for (let i = 0; i < length; i++) text += String.fromCharCode(r.get(7));
  if (!SCRAMBLE_TEXT.test(text)) throw new Error('scramble');
  return text;
}

/** The time steps between turns, from the first (at 0): rounded to `tick` (TICK_MS), never back. */
export function turnTicks(turns: readonly TimedTurn[], tick = TICK_MS): number[] {
  let before = 0;
  return turns.map((turn) => {
    const at = Math.max(before, Math.round(turn.t / tick));
    const step = at - before;
    before = at;
    return step;
  });
}

/** The Exp-Golomb parameter that writes `values` shortest. */
export function bestK(values: readonly number[]): number {
  const cost = (k: number) => values.reduce((sum, v) => sum + 2 * Math.floor(Math.log2(Math.floor(v / 2 ** k) + 1)) + 1 + k, 0);
  let best = 0;
  for (let k = 1; k < 8; k++) if (cost(k) < cost(best)) best = k;
  return best;
}

function writeShared(s: Shared): Uint8Array | null {
  const w = new Writer();
  const holds = s.holds && s.turns ? parseHolds(s.holds) : null;
  const tick = holds ? HOLDS_TICK_MS : TICK_MS;
  w.put(holds ? SOLVE_LINK_HOLDS_VERSION : SOLVE_LINK_VERSION, 8);
  w.put(SOLVE_EVENTS.indexOf(s.event), 2);
  w.put(s.timer === 'cube' ? 1 : 0, 1);
  w.put(PENALTIES.indexOf(s.penalty), 2);
  w.eg(Math.round(s.ms), 10);
  w.put(s.inspectionMs !== undefined ? 1 : 0, 1);
  if (s.inspectionMs !== undefined) w.eg(Math.max(0, Math.round(s.inspectionMs)), 10);
  writeScramble(w, s.scramble);

  // How it was held: none, by colours, or (older records) by name.
  const holding = s.holding;
  if (holding === undefined) w.put(0, 2);
  else if (typeof holding === 'string' && CUBE_HOLDINGS.includes(holding)) {
    w.put(2, 2);
    w.put(CUBE_HOLDINGS.indexOf(holding), 3);
  } else {
    const i = holdingIndex(typeof holding === 'string' ? holdingColours(holding) : holding);
    if (i < 0) return null;
    w.put(1, 2);
    w.put(i, 5);
  }
  w.put(s.scrambleHolding ? 1 : 0, 1);
  if (s.scrambleHolding) {
    const i = holdingIndex(s.scrambleHolding);
    if (i < 0) return null;
    w.put(i, 5);
  }
  w.put(s.crossColour ? 1 : 0, 1);
  if (s.crossColour) w.put(CUBE_COLOURS.indexOf(s.crossColour), 3);

  w.put(s.turns ? 1 : 0, 1);
  if (s.turns) {
    const ticks = turnTicks(s.turns, tick);
    const k = bestK(ticks);
    w.eg(s.turns.length, 6);
    w.put(k, 3);
    s.turns.forEach((turn, i) => {
      w.put(FACES.indexOf(turn.face) * 2 + (turn.amount === 3 ? 1 : 0), 4);
      w.eg(ticks[i], k);
    });
  }
  w.put(s.split ? 1 : 0, 1);
  if (s.split) {
    const { cross, ends } = s.split;
    if (ends.length > 7) return null;
    w.put(FACES.indexOf(cross), 3);
    w.put(ends.length, 3);
    let before = -1;
    for (const end of ends) {
      if (end < before) return null;
      w.eg(end - before, 2);
      before = end;
    }
  }
  if (holds) writeHolds(w, holds);
  return w.bytes();
}

/**
 * Version 2's holds: how many, then each holding (5 bits) and its time to
 * the millisecond: the first's from the first turn (a sign, then how far),
 * each other's after the one before.
 */
function writeHolds(w: Writer, holds: readonly Hold[]) {
  const at = holds.map((h) => Math.round(h.t / HOLDS_TICK_MS));
  const steps = at.slice(1).map((t, i) => Math.max(0, t - at[i]));
  const k = bestK(steps);
  w.eg(holds.length - 1, 2);
  w.put(k, 3);
  holds.forEach((hold, i) => {
    w.put(holdingIndex(hold.holding), 5);
    if (i === 0) {
      w.put(at[0] < 0 ? 1 : 0, 1);
      w.eg(Math.min(DAY_MS, Math.abs(at[0])), 6);
    } else w.eg(steps[i - 1], k);
  });
}

function readHolds(r: Reader): Hold[] {
  const count = r.eg(2, MAX_HOLDS - 1) + 1;
  const k = r.get(3);
  const holds: Hold[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const h = r.get(5);
    if (h >= HOLDINGS.length) throw new Error('holding');
    if (i === 0) {
      const negative = r.get(1);
      at = r.eg(6, DAY_MS / HOLDS_TICK_MS) * (negative ? -1 : 1);
    } else at += r.eg(k, DAY_MS / HOLDS_TICK_MS);
    if (Math.abs(at * HOLDS_TICK_MS) > DAY_MS) throw new Error('range');
    holds.push({ t: at * HOLDS_TICK_MS, holding: HOLDINGS[h] });
  }
  return holds;
}

function readShared(bytes: Uint8Array): Shared {
  const r = new Reader(bytes);
  const version = r.get(8);
  if (version !== SOLVE_LINK_VERSION && version !== SOLVE_LINK_HOLDS_VERSION) throw new Error('version');
  const tick = version === SOLVE_LINK_HOLDS_VERSION ? HOLDS_TICK_MS : TICK_MS;
  const event = SOLVE_EVENTS[r.get(2)];
  const timer = r.get(1) ? 'cube' : 'hand';
  const p = r.get(2);
  if (p >= PENALTIES.length) throw new Error('penalty');
  const penalty = PENALTIES[p];
  const ms = r.eg(10, DAY_MS);
  const inspectionMs = r.get(1) ? r.eg(10, DAY_MS) : undefined;
  const scramble = readScramble(r);

  let holding: SolveRecord['holding'];
  const kind = r.get(2);
  if (kind === 1) {
    const i = r.get(5);
    if (i >= HOLDINGS.length) throw new Error('holding');
    holding = HOLDINGS[i];
  } else if (kind === 2) holding = CUBE_HOLDINGS[r.get(3)];
  else if (kind !== 0) throw new Error('holding');
  let scrambleHolding: ColourHolding | undefined;
  if (r.get(1)) {
    const i = r.get(5);
    if (i >= HOLDINGS.length) throw new Error('holding');
    scrambleHolding = HOLDINGS[i];
  }
  let crossColour: CubeColour | undefined;
  if (r.get(1)) {
    const c = r.get(3);
    if (c >= CUBE_COLOURS.length) throw new Error('colour');
    crossColour = CUBE_COLOURS[c];
  }

  let turns: TimedTurn[] | undefined;
  if (r.get(1)) {
    const count = r.eg(6, MAX_TURNS);
    const k = r.get(3);
    let at = 0;
    turns = [];
    for (let i = 0; i < count; i++) {
      const code = r.get(4);
      if (code >= 12) throw new Error('turn');
      at += r.eg(k, DAY_MS / tick);
      if (at * tick > DAY_MS) throw new Error('range');
      turns.push({ face: FACES[code >> 1], amount: code & 1 ? 3 : 1, t: at * tick });
    }
  }
  let split: CfopSplit | undefined;
  if (r.get(1)) {
    const c = r.get(3);
    if (c >= FACES.length) throw new Error('face');
    const count = r.get(3);
    const ends: number[] = [];
    let before = -1;
    for (let i = 0; i < count; i++) {
      before += r.eg(2, MAX_TURNS);
      ends.push(before);
    }
    split = { cross: FACES[c], ends };
  }
  // Version 2 has holds, and so turns.
  const holds = version === SOLVE_LINK_HOLDS_VERSION ? readHolds(r) : undefined;
  if (holds && !turns) throw new Error('holds');
  if (!r.done()) throw new Error('trailing');
  return {
    event, timer, ms, scramble,
    ...(penalty ? { penalty } : {}),
    ...(inspectionMs !== undefined ? { inspectionMs } : {}),
    ...(holding !== undefined ? { holding } : {}),
    ...(scrambleHolding ? { scrambleHolding } : {}),
    ...(crossColour ? { crossColour } : {}),
    ...(turns ? { turns } : {}),
    ...(split ? { split } : {}),
    ...(holds ? { holds } : {}),
  };
}

/** Whether a solve read back holds together: its scramble can be followed, and its turns made from it end each stage where it says. */
function holdsTogether(s: Shared): boolean {
  const frame = (s.scrambleHolding && colourFrame(s.scrambleHolding)) ?? holdingFrame('white-green');
  if (!planSetup(s.scramble, frame)) return false;
  if (!s.turns !== !s.split) return false;
  if (s.holds && !parseHolds(s.holds)) return false;
  if (!s.turns || !s.split) return true;
  if (s.split.ends.some((end) => end >= s.turns!.length)) return false;
  const replay = replayRecord(s);
  return !!replay && sameEnds(splitMode(s.event, replay.start, replay.states, s.split.cross).ends, s.split.ends);
}

/** A record as a link would give it back: its turn times to TICK_MS, its moves counted again. */
function asRecord(s: Shared): SolveRecord {
  return {
    id: SHARED_ID, version: 1, recordedAt: SHARED_AT, ...s,
    ...(s.turns && s.split ? { moveCount: cfopMoveCount(s.turns, s.split, null, s.holds ? planHolds(s.turns, s.holds) : null) } : {}),
  };
}

/** The solve's data for its link; null when it cannot be read back (turns that do not replay to its stages). */
export function encodeSolveLink(record: SolveRecord): string | null {
  const { event, ms, penalty, inspectionMs, scramble, holding, scrambleHolding, crossColour, turns, split, holds } = record;
  const timer = record.readFrom ? 'hand' : record.timer;
  const bytes = writeShared({ event, timer, ms, penalty, inspectionMs, scramble, holding, scrambleHolding, crossColour, turns, split, holds });
  const data = bytes && toBase64Url(bytes);
  return data && data.length <= SOLVE_LINK_MAX && decodeSolveLink(data) ? data : null;
}

/** The solve in a link's data, or null when it is not one this version can read. */
export function decodeSolveLink(data: string | null | undefined): SolveRecord | null {
  if (!data || data.length > SOLVE_LINK_MAX) return null;
  const bytes = fromBase64Url(data);
  if (!bytes) return null;
  let shared: Shared;
  try {
    shared = readShared(bytes);
  } catch {
    return null;
  }
  return holdsTogether(shared) ? asRecord(shared) : null;
}

/** The link to a solve on `origin`; null as for encodeSolveLink. */
export function solveLink(record: SolveRecord, origin: string): string | null {
  const data = encodeSolveLink(record);
  return data && `${origin}${SOLVE_LINK_PATH}?${SOLVE_LINK_PARAM}=${data}`;
}
