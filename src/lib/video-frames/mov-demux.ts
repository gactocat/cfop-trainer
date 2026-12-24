// The little of a QuickTime / MP4 file WebCodecs needs: the video track's
// samples (where they are, when they are shown, which are key frames), the
// decoder's configuration, the rotation and whether the colours are HDR. Reads
// only the header (`moov`) of the file, never the whole.

export interface MovSample { offset: number; size: number; time: number; key: boolean }

export interface MovVideo {
  /** For VideoDecoder. */
  codec: string;
  fourcc: string;
  description: Uint8Array;
  hdr: boolean;
  width: number;
  height: number;
  /** Quarter turns clockwise to stand upright. */
  turns: number;
  duration: number;
  /** In decoding order. */
  samples: MovSample[];
}

interface Box { type: string; start: number; end: number }

function boxes(view: DataView, start: number, end: number): Box[] {
  const found: Box[] = [];
  for (let at = start; at + 8 <= end;) {
    let size = view.getUint32(at);
    const type = fourcc(view, at + 4);
    let head = 8;
    if (size === 1) { size = Number(view.getBigUint64(at + 8)); head = 16; }
    if (size === 0) size = end - at;
    if (size < head) break;
    found.push({ type, start: at + head, end: Math.min(end, at + size) });
    at += size;
  }
  return found;
}

const fourcc = (view: DataView, at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));

function find(view: DataView, box: Box, ...path: string[]): Box | null {
  let at: Box | undefined = box;
  for (const type of path) {
    at = boxes(view, at.start, at.end).find((child) => child.type === type);
    if (!at) return null;
  }
  return at;
}

async function readMoov(file: Blob): Promise<DataView> {
  for (let at = 0; at + 8 <= file.size;) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    let size = head.getUint32(0);
    if (size === 1) size = Number(head.getBigUint64(8));
    if (size === 0) size = file.size - at;
    if (size < 8) break;
    if (fourcc(head, 4) === 'moov') return new DataView(await file.slice(at, at + size).arrayBuffer());
    at += size;
  }
  throw new Error('No moov box');
}

export async function demuxVideo(file: Blob): Promise<MovVideo> {
  const view = await readMoov(file);
  const moov = boxes(view, 0, view.byteLength)[0];
  const track = boxes(view, moov.start, moov.end).find((box) => {
    const handler = box.type === 'trak' && find(view, box, 'mdia', 'hdlr');
    return handler && fourcc(view, handler.start + 8) === 'vide';
  });
  if (!track) throw new Error('No video track');
  const need = (...path: string[]) => {
    const box = find(view, track, ...path);
    if (!box) throw new Error(`No ${path.at(-1)} box`);
    return box;
  };

  const mdhd = need('mdia', 'mdhd').start;
  const long = view.getUint8(mdhd) === 1;
  const scale = view.getUint32(mdhd + (long ? 20 : 12));
  const duration = (long ? Number(view.getBigUint64(mdhd + 24)) : view.getUint32(mdhd + 16)) / scale;

  const tkhd = need('tkhd').start;
  const matrix = tkhd + (view.getUint8(tkhd) === 1 ? 52 : 40);
  const turns = (Math.round(Math.atan2(view.getInt32(matrix + 4), view.getInt32(matrix)) / (Math.PI / 2)) + 4) % 4;

  // The first edit's start in the track is the video's time 0.
  let start = 0;
  const elst = find(view, track, 'edts', 'elst');
  if (elst) {
    const wide = view.getUint8(elst.start) === 1;
    for (let i = 0, at = elst.start + 8; i < view.getUint32(elst.start + 4); i++, at += wide ? 20 : 12) {
      const time = wide ? Number(view.getBigInt64(at + 8)) : view.getInt32(at + 4);
      if (time >= 0) { start = time; break; }
    }
  }

  // The sample table.
  const stsd = need('mdia', 'minf', 'stbl', 'stsd');
  const entry = boxes(view, stsd.start + 8, stsd.end)[0];
  const inside: Box = { type: entry.type, start: entry.start + 78, end: entry.end };
  const config = find(view, inside, 'hvcC') ?? find(view, inside, 'avcC');
  if (!config) throw new Error(`Cannot decode ${entry.type}`);
  const description = new Uint8Array(view.buffer.slice(config.start, config.end));
  const colr = find(view, inside, 'colr');
  const curve = colr ? view.getUint16(colr.start + 6) : 1;

  const table = (type: string, optional = false) => {
    const box = find(view, track, 'mdia', 'minf', 'stbl', type);
    if (!box && !optional) throw new Error(`No ${type} box`);
    return box?.start ?? null;
  };
  const stsz = table('stsz')!;
  const count = view.getUint32(stsz + 8);
  const same = view.getUint32(stsz + 4);
  const size = (i: number) => same || view.getUint32(stsz + 12 + i * 4);

  const decodeTimes = new Float64Array(count);
  const stts = table('stts')!;
  for (let i = 0, n = 0, time = 0; i < view.getUint32(stts + 4); i++) {
    for (let run = view.getUint32(stts + 8 + i * 8); run > 0 && n < count; run--) {
      decodeTimes[n++] = time;
      time += view.getUint32(stts + 12 + i * 8);
    }
  }
  const ctts = table('ctts', true);
  if (ctts !== null) {
    for (let i = 0, n = 0; i < view.getUint32(ctts + 4); i++) {
      for (let run = view.getUint32(ctts + 8 + i * 8); run > 0 && n < count; run--) decodeTimes[n++] += view.getInt32(ctts + 12 + i * 8);
    }
  }
  const stss = table('stss', true);
  const keys = stss === null ? null : new Set(Array.from({ length: view.getUint32(stss + 4) }, (_, i) => view.getUint32(stss + 8 + i * 4) - 1));

  const co64 = table('co64', true);
  const chunks = co64 ?? table('stco')!;
  const chunkCount = view.getUint32(chunks + 4);
  const stsc = table('stsc')!;
  const runs = view.getUint32(stsc + 4);
  const samples: MovSample[] = [];
  for (let chunk = 0, run = 0; chunk < chunkCount; chunk++) {
    while (run + 1 < runs && view.getUint32(stsc + 8 + (run + 1) * 12) <= chunk + 1) run++;
    let offset = co64 !== null ? Number(view.getBigUint64(chunks + 8 + chunk * 8)) : view.getUint32(chunks + 8 + chunk * 4);
    for (let i = view.getUint32(stsc + 12 + run * 12); i > 0 && samples.length < count; i--) {
      const n = samples.length;
      samples.push({ offset, size: size(n), time: (decodeTimes[n] - start) / scale, key: keys === null || keys.has(n) });
      offset += size(n);
    }
  }

  return {
    codec: codecString(entry.type, description), fourcc: entry.type, description,
    hdr: curve === 16 || curve === 18, // PQ, HLG
    width: view.getUint16(entry.start + 24), height: view.getUint16(entry.start + 26),
    turns, duration, samples,
  };
}

const hex = (n: number, digits = 2) => n.toString(16).padStart(digits, '0');

function codecString(type: string, config: Uint8Array): string {
  if (type.startsWith('avc')) return `${type}.${hex(config[1])}${hex(config[2])}${hex(config[3])}`;
  // ISO 14496-15, E.3: profile, its compatibility flags with their bits
  // reversed, tier and level, then the constraint bytes without the zeros at the end.
  const flags = ((config[2] << 24) | (config[3] << 16) | (config[4] << 8) | config[5]) >>> 0;
  let reversed = 0;
  for (let i = 0; i < 32; i++) reversed = ((reversed << 1) | ((flags >>> i) & 1)) >>> 0;
  const constraints = [...config.slice(6, 12)];
  while (constraints.length && constraints.at(-1) === 0) constraints.pop();
  const space = ['', 'A', 'B', 'C'][config[1] >> 6];
  return [type, `${space}${config[1] & 31}`, reversed.toString(16), `${config[1] & 32 ? 'H' : 'L'}${config[12]}`, ...constraints.map((byte) => hex(byte))].join('.');
}
