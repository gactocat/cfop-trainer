// The Stats page's side of stats-worker.ts: what was read of each solve
// (record-facts.ts), kept in memory for the page's life, so going back to
// it or to another kind of solve reads only solves not read before. Each
// level (the figures, the cases, the fewest moves) is read for every solve
// asked for before the next, so the page shows what it can as soon as it
// can. Where no worker can start, the same code runs here, a few solves at
// a time between paints.

import type { FactsLevel, RecordFacts } from '@/lib/solve/record-facts';
import type { StatsRequest, StatsResponse } from '@/lib/solve/stats-worker';
import type { SolveRecord } from '@/lib/solve/solve-record';

const LEVELS: readonly FactsLevel[] = ['figures', 'cases', 'optimal'];
/** The last level: a solve timed by hand has nothing to read, so it is there at once. */
export const ALL_READ = LEVELS.length - 1;

const facts = new Map<string, RecordFacts>();
/** The last level read of each solve (its index in LEVELS). */
const done = new Map<string, number>();
const wanted = new Map<string, SolveRecord>();
const sent = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let running = false;

export const subscribeFacts = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getFactsVersion = () => version;
export const getFactsServerVersion = () => 0;

/** What has been read of a solve. */
export const factsOf = (id: string): RecordFacts | undefined => facts.get(id);

/** The level read of every one of `records` (-1 when not even their figures are in). */
export function levelRead(records: readonly SolveRecord[]): number {
  let least = ALL_READ;
  for (const record of records) {
    if (!record.turns) continue;
    least = Math.min(least, done.get(record.id) ?? -1);
    if (least < 0) break;
  }
  return least;
}

// --- The worker

let worker: Worker | null | undefined;
let nextId = 1;
const replies = new Map<number, { resolve: (facts: RecordFacts[]) => void; reject: (error: Error) => void }>();

function startWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./stats-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
    return null;
  }
  worker.addEventListener('message', (event: MessageEvent<StatsResponse>) => {
    const reply = replies.get(event.data.id);
    if (!reply) return;
    replies.delete(event.data.id);
    if (event.data.facts) reply.resolve(event.data.facts);
    else reply.reject(new Error(event.data.error ?? 'stats worker failed'));
  });
  // The script did not load or crashed: read here from now on.
  worker.addEventListener('error', () => {
    worker?.terminate();
    worker = null;
    sent.clear();
    for (const reply of replies.values()) reply.reject(new Error('stats worker stopped'));
    replies.clear();
  });
  return worker;
}

/** Read here, a few solves at a time, letting the page paint between. */
async function readHere(level: FactsLevel, records: readonly SolveRecord[]): Promise<RecordFacts[]> {
  const { recordFacts } = await import('@/lib/solve/record-facts');
  const out: RecordFacts[] = [];
  for (let i = 0; i < records.length; i += 40) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const record of records.slice(i, i + 40)) out.push(recordFacts(record, level));
  }
  return out;
}

async function read(level: FactsLevel, records: readonly SolveRecord[]): Promise<RecordFacts[]> {
  const target = typeof Worker === 'undefined' ? null : startWorker();
  if (!target) return readHere(level, records);
  const id = nextId++;
  const request: StatsRequest = { id, level, records: records.map((r) => (sent.has(r.id) ? r.id : r)) };
  try {
    const result = await new Promise<RecordFacts[]>((resolve, reject) => {
      replies.set(id, { resolve, reject });
      target.postMessage(request);
    });
    records.forEach((r) => sent.add(r.id));
    return result;
  } catch {
    return readHere(level, records);
  }
}

async function pump() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      // The lowest level some solve still lacks, and the solves that lack it.
      const waiting = [...wanted.values()];
      const level = Math.min(...waiting.map((r) => (done.get(r.id) ?? -1) + 1));
      if (!Number.isFinite(level) || level > ALL_READ) break;
      const batch = waiting.filter((r) => (done.get(r.id) ?? -1) + 1 === level);
      const results = await read(LEVELS[level], batch);
      for (const f of results) facts.set(f.id, { ...facts.get(f.id), ...f });
      for (const r of batch) {
        done.set(r.id, level);
        if (level === ALL_READ) wanted.delete(r.id);
      }
      version++;
      listeners.forEach((l) => l());
    }
  } finally {
    running = false;
  }
}

/** Read every level of `records` not read yet (hand-timed solves have nothing to read). */
export function requestFacts(records: readonly SolveRecord[]) {
  let added = false;
  for (const record of records) {
    if (!record.turns || (done.get(record.id) ?? -1) >= ALL_READ || wanted.has(record.id)) continue;
    wanted.set(record.id, record);
    added = true;
  }
  if (added) void pump();
}
