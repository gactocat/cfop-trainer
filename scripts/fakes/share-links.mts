// For the short share links' checks: links of solves made by the repo's own
// scripts (nobody's data), and the database's two functions as Supabase
// answers them, either played in memory or run by PGlite with the migration
// as written (scripts/verify-share-link-db.mts), as a fetch or over HTTP.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { encodePracticeLink, linkSolution } from '@/lib/practice-link';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { modeHandSolve } from '@/lib/solve/mode-record';
import { encodeSolveLink, SOLVE_LINK_MAX } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** The id the database makes from a link's data, worked out apart from it. */
export function idOf(data: string, length = 8): string {
  let n = BigInt(`0x${createHash('sha256').update(data).digest('hex').slice(0, 32)}`);
  let id = '';
  for (let i = 0; i < length; i++) { id += ALPHABET[Number(n % BigInt(58))]; n /= BigInt(58); }
  return id;
}

/** Solves of the four kinds, by a smart cube and by hand. */
export function sampleSolves(): SolveRecord[] {
  const dir = mkdtempSync(join(tmpdir(), 'share-links-'));
  try {
    execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(dir, 'solves.json')], { stdio: 'ignore' });
    return JSON.parse(readFileSync(join(dir, 'solves.json'), 'utf8')) as SolveRecord[];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const T_PERM = PRESET_ALGORITHMS.T[0];
/** A T perm with a smart cube, `seed` its pace. */
export function samplePractice(seed = 0): string {
  const cube = exampleCubeSolve({
    holding: 'yellow-blue', setup: invertAlg(rotationNeutral(T_PERM)), solution: T_PERM, recognitionMs: 820 + seed,
    pace: { move: 140 + seed, pauses: { 4: 380, 9: 260 } },
  })!;
  const replay = practiceReplay({ holding: 'yellow-blue', solution: T_PERM, seconds: cube.executionMs / 1000, recognitionMs: cube.recognitionMs, cube })!;
  return encodePracticeLink({
    practice: 'pll', caseId: 'T', solution: linkSolution(T_PERM), ms: cube.executionMs, recognitionMs: cube.recognitionMs,
    moveCount: replay.moves.length, cube,
  })!;
}
export const HAND_SOLVE = encodeSolveLink(modeHandSolve('cfop', "R U R' U' F2 D L2 B' R2 U2", 12_345))!;

/** The longest link there can be: a solve with hundreds of turns back and forth before it. */
export function longestLink(solves: readonly SolveRecord[]): string {
  const base = solves.find((s) => s.event === 'cfop' && s.turns && s.split && encodeSolveLink(s))!;
  const made = (extra: number) => {
    // U and U' in turn before the first move change nothing, and end no stage the solve did not start in.
    const before = Array.from({ length: extra * 2 }, (_, i) => ({ face: 'U' as const, amount: (i % 2 ? 3 : 1) as 1 | 3, t: i * 1000 + ((i * 7919) % 97) * 10 }));
    const at = before.length * 1000;
    return encodeSolveLink({ ...base, turns: [...before, ...base.turns!.map((turn) => ({ ...turn, t: turn.t + at }))], split: { ...base.split!, ends: base.split!.ends.map((end) => end + before.length) } });
  };
  let low = 0;
  let high = 1000;
  while (high - low > 1) { const mid = (low + high) >> 1; if (made(mid)) low = mid; else high = mid; }
  const data = made(low)!;
  if (data.length < SOLVE_LINK_MAX - 40) throw new Error(`the longest link made has ${data.length} characters`);
  return data;
}

type Answer = { status: number; body: unknown };
export type Rpc = (name: string, args: Record<string, unknown>) => Promise<Answer>;

/** The two functions in memory, without the limits. */
export function memoryRpc(rows = new Map<string, string>()): Rpc {
  return async (name, args) => {
    if (name === 'read_share_link') return { status: 200, body: rows.get(String(args.p_id)) ?? null };
    if (name !== 'save_share_link') return { status: 404, body: { code: 'PGRST202' } };
    const data = String(args.p_data);
    let length = 8;
    while (rows.has(idOf(data, length)) && rows.get(idOf(data, length)) !== data) length++;
    rows.set(idOf(data, length), data);
    return { status: 200, body: idOf(data, length) };
  };
}

/** `rpc` as the fetch the server's code is given. */
export const rpcFetch = (rpc: Rpc): typeof fetch => async (input, init) => {
  const name = /\/rest\/v1\/rpc\/(\w+)$/.exec(String(input))?.[1];
  if (!name) throw new Error(`asked for ${String(input)}`);
  const { status, body } = await rpc(name, JSON.parse(String(init?.body)) as Record<string, unknown>);
  return Response.json(body, { status });
};

/** A Supabase at `port` for a running app: `answer` may be swapped, `delay` held. Other requests get what the keep-alive expects. */
export async function serveRpc(port: number, rpc: Rpc): Promise<{ server: Server; set: (next: Rpc) => void; delay: (ms: number) => void; calls: string[] }> {
  let now = rpc;
  let wait = 0;
  const calls: string[] = [];
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', (part) => { raw += part; });
    request.on('end', () => void (async () => {
      const name = /\/rest\/v1\/rpc\/(\w+)$/.exec(request.url ?? '')?.[1];
      if (name) calls.push(name);
      const { status, body } = name ? await now(name, JSON.parse(raw || '{}') as Record<string, unknown>) : { status: 401, body: { code: '42501' } };
      if (wait && name === 'save_share_link') await new Promise((resolve) => setTimeout(resolve, wait));
      if (status === 0) return void request.socket.destroy();
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    })());
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', () => resolve()); });
  return { server, set: (next) => { now = next; }, delay: (ms) => { wait = ms; }, calls };
}
