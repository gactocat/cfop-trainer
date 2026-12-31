// SAMPLE, this branch only: made-up solves (public/stats-demo.json, from
// scripts/evaluation-solves.mjs) put into this browser, to try Stats and the
// list on a preview: ?demo=1 for the 75, ?demo=500 for as many, ?demo=0 takes
// them away. A guest's browser only, never an account, and never on cfop.app.

import { SOLVES_DB_NAME } from '@/lib/solve-store';
import type { SolveRecord } from '@/lib/solve/solve-record';

const PREFIX = 'demo-';
const MANY = 2000;
/** Each further copy of the solves is this much older. */
const APART = 9 * 86_400_000;

export const demoAllowed = () => !/(^|\.)cfop\.app$/.test(window.location.hostname);

/** How many the address asks for; null when it does not. */
export function demoAsked(): number | null {
  const asked = new URLSearchParams(window.location.search).get('demo');
  if (asked === null || !demoAllowed() || !/^\d+$/.test(asked)) return null;
  return asked === '1' ? 75 : Math.min(MANY, Number(asked));
}

/** Puts `count` of them in place of any from before, and loads the page again. */
export async function fillDemo(count: number): Promise<void> {
  const made = await (await fetch('/stats-demo.json')).json() as SolveRecord[];
  const late = Date.now() - 60_000 - Date.parse(made[0].recordedAt);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(SOLVES_DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction('solves', 'readwrite');
  tx.objectStore('solves').delete(IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`));
  for (let i = 0; i < count; i++) {
    const solve = made[i % made.length];
    const at = Date.parse(solve.recordedAt) + late - Math.floor(i / made.length) * APART;
    tx.objectStore('solves').put({ ...solve, id: `${PREFIX}${String(i).padStart(4, '0')}`, recordedAt: new Date(at).toISOString() });
  }
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
  db.close();
  const url = new URL(window.location.href);
  url.searchParams.delete('demo');
  window.location.replace(url);
}
