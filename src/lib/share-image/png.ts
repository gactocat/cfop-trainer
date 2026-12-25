// PNG read and written with Node's zlib alone, for the share image's cube
// (cube-pieces.ts): its pieces are kept as PNGs, and the cube made of them
// goes to Satori as one. 8-bit RGBA without interlacing only, which is what
// encodePng writes and a browser's canvas gives.

import { deflateSync, inflateSync } from 'node:zlib';

/** Straight (not premultiplied) RGBA, row by row. */
export interface Pixels { width: number; height: number; data: Uint8Array }

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BPP = 4;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(file: Buffer): Pixels {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  const parts: Buffer[] = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('not an 8-bit RGBA PNG');
    } else if (type === 'IDAT') parts.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * BPP;
  const data = new Uint8Array(stride * height);
  // A loop for each filter, with no test inside it: a theme's pieces are 11 MB of these.
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    const filter = raw[from - 1];
    // The first row's above, and the first pixel's left, are zeros.
    const above = y > 0 ? to - stride : -1;
    if (filter === 0 || (filter === 2 && above < 0)) data.set(raw.subarray(from, from + stride), to);
    else if (filter === 2) for (let x = 0; x < stride; x++) data[to + x] = raw[from + x] + data[above + x];
    else {
      for (let x = 0; x < BPP; x++) {
        const b = above < 0 ? 0 : data[above + x];
        data[to + x] = raw[from + x] + (filter === 1 ? 0 : filter === 3 ? b >> 1 : b);
      }
      if (filter === 1) for (let x = BPP; x < stride; x++) data[to + x] = raw[from + x] + data[to + x - BPP];
      else if (above < 0) for (let x = BPP; x < stride; x++) data[to + x] = raw[from + x] + (filter === 3 ? data[to + x - BPP] >> 1 : data[to + x - BPP]);
      else if (filter === 3) for (let x = BPP; x < stride; x++) data[to + x] = raw[from + x] + ((data[to + x - BPP] + data[above + x]) >> 1);
      else for (let x = BPP; x < stride; x++) data[to + x] = raw[from + x] + paeth(data[to + x - BPP], data[above + x], data[above + x - BPP]);
    }
  }
  return { width, height, data };
}

/** `level`: zlib's; `small` tries every filter on each row, for a file that is kept. */
export function encodePng({ width, height, data }: Pixels, { level = 1, small = false }: { level?: number; small?: boolean } = {}): Buffer {
  const stride = width * BPP;
  const raw = new Uint8Array((stride + 1) * height);
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    let least = Infinity;
    // Up alone when made to be read at once.
    for (const filter of small ? [0, 1, 2, 3, 4] : [2]) {
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const i = y * stride + x;
        const a = x >= BPP ? data[i - BPP] : 0;
        const b = y > 0 ? data[i - stride] : 0;
        const guess = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1
          : paeth(a, b, x >= BPP && y > 0 ? data[i - stride - BPP] : 0);
        const v = (data[i] - guess) & 0xff;
        row[x] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < least) {
        least = sum;
        raw[at] = filter;
        raw.set(row, at + 1);
      }
    }
  }
  const chunk = (type: string, body: Uint8Array) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    out.set(body, 8);
    out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level })), chunk('IEND', new Uint8Array())]);
}
