// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/seed-review-solves.mts [options]
//
// CFOP solve records for the App Store review account, whose reviewers rarely
// have a smart cube: without records they never see a solve's result (the
// stages table, stepping through the solve, the share image). It makes about
// a dozen solves spread over the last two weeks, most timed by a smart cube
// and a few by hand, and checks each the way the screens read it.
//
// How a cube solve is invented and checked: invented-solves.mts.
//
// Options:
//   --seed <n>     the random source (default 20261201), so a dry run and the upload make the same solves
//   --out <file>   write the records as JSON (for loading into a browser's guest storage to look at them)
//   --upload       save them to the review account. It signs in as the app does (the public key and the
//                  account's own session, so the database's row rules apply) with the email and password
//                  in the macOS Keychain (service cfop-review-account: the account name is the email, the
//                  password the secret), neither ever printed; it refuses an account that already has
//                  solves, and signs out (this session only) when done. The Supabase URL and public key are
//                  the app's settings, as scripts/reply-dev-note.mjs reads them.
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { type CubeColour } from '@/lib/smart-cube/holding';
import { modeHandSolve } from '@/lib/solve/mode-record';
import { generateScramble } from '@/lib/solve/scramble';
import { type SolveRecord } from '@/lib/solve/solve-record';
import { averageOf, countedMs, formatSolveTime } from '@/lib/solve/solve-stats';
import { seeded, solveMaker, type Made } from './invented-solves.mts';
import { supabaseConfig } from './reply-dev-note.mjs';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const SEED = Number(option('--seed') ?? 20261201);
const OUT = option('--out');
const UPLOAD = args.includes('--upload');

const random = seeded(SEED);
const between = (lo: number, hi: number) => lo + (hi - lo) * random();
const cubeSolve = solveMaker(random);

// --- The solves, oldest first: evenings over the last twelve days, a few at a time

const PLAN: ({ kind: 'cube'; cross: CubeColour; target: [number, number] } | { kind: 'hand'; ms: number; plus2?: boolean })[] = [
  { kind: 'hand', ms: 21_884 },
  { kind: 'cube', cross: 'white', target: [21_000, 24_800] },
  { kind: 'cube', cross: 'white', target: [19_000, 23_000] },
  { kind: 'cube', cross: 'white', target: [20_000, 24_000] },
  { kind: 'hand', ms: 18_517, plus2: true },
  { kind: 'cube', cross: 'yellow', target: [18_000, 21_500] },
  { kind: 'cube', cross: 'white', target: [17_500, 21_000] },
  { kind: 'cube', cross: 'white', target: [18_500, 22_000] },
  { kind: 'cube', cross: 'white', target: [15_500, 18_000] },
  { kind: 'hand', ms: 19_306 },
  { kind: 'cube', cross: 'white', target: [16_500, 20_000] },
  { kind: 'cube', cross: 'yellow', target: [17_000, 20_500] },
  { kind: 'cube', cross: 'white', target: [16_000, 19_500] },
];
/** Days ago each solve was made, in the plan's order (sessions of one to three). */
const DAYS_AGO = [12, 12, 10, 10, 8, 7, 7, 5, 4, 4, 2, 1, 1];

function when(i: number, today: Date): Date {
  const day = new Date(today);
  day.setUTCDate(day.getUTCDate() - DAYS_AGO[i]);
  // An evening in Japan (11:00-14:00 UTC), the solves of one session a minute or two apart.
  const session = DAYS_AGO.indexOf(DAYS_AGO[i]);
  const startMinute = 11 * 60 + Math.floor(seeded(SEED + DAYS_AGO[i])() * 150);
  day.setUTCHours(0, startMinute + (i - session) * 2, Math.floor(random() * 60), Math.floor(random() * 1000));
  return day;
}

const today = new Date();
const made: Made[] = PLAN.map((p, i) => {
  const now = when(i, today);
  if (p.kind === 'hand') {
    const scramble = generateScramble(random);
    const record = modeHandSolve('cfop', scramble, p.ms, { inspectionMs: Math.round(between(6_000, 11_000)), ...(p.plus2 ? { penalty: 'plus2' as const } : {}) }, now);
    return { record, notes: `by hand${p.plus2 ? ', +2' : ''}` };
  }
  return cubeSolve(p.cross, p.target, now);
});
const records = made.map((m) => m.record);

made.forEach(({ record, notes }) => {
  console.log(`${record.recordedAt.slice(0, 16)}  ${record.timer.padEnd(4)}  ${formatSolveTime(countedMs(record)).padStart(6)}  ${notes}`);
});
const newestFirst = records.map(countedMs).reverse();
console.log(`best ${formatSolveTime(Math.min(...newestFirst))}, ao5 ${formatSolveTime(averageOf(newestFirst, 5), { average: true })}, ao12 ${formatSolveTime(averageOf(newestFirst, 12), { average: true })}`);

if (OUT) {
  await writeFile(OUT, JSON.stringify(records));
  console.log(`written to ${OUT}`);
}
if (UPLOAD) await upload(records);

// --- The upload, as the app saves solves (solve-store.ts)

function keychain(withSecret: boolean): Promise<string> {
  const argv = ['find-generic-password', '-s', 'cfop-review-account', ...(withSecret ? ['-w'] : [])];
  return new Promise((resolve, reject) => {
    execFile('security', argv, { encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error('The review account is not in the Keychain (service cfop-review-account)'));
      else resolve(stdout);
    });
  });
}

async function upload(solves: SolveRecord[]) {
  const email = /"acct"<blob>="([^"]+)"/.exec(await keychain(false))?.[1];
  const password = (await keychain(true)).replace(/\n$/, '');
  if (!email || !password) throw new Error('The Keychain item has no account name or password');
  const { url, key } = await supabaseConfig();
  const json = { apikey: key, 'Content-Type': 'application/json' };

  const signIn = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: json, body: JSON.stringify({ email, password }) });
  if (!signIn.ok) throw new Error(`Sign-in refused (${signIn.status})`);
  const session = await signIn.json() as { access_token: string; user: { id: string } };
  const auth = { ...json, Authorization: `Bearer ${session.access_token}` };
  try {
    const existing = await fetch(`${url}/rest/v1/solves?select=id&limit=1`, { headers: auth });
    if (!existing.ok) throw new Error(`Could not read the account's solves (${existing.status})`);
    if (((await existing.json()) as unknown[]).length > 0) throw new Error('The account already has solves; nothing was saved');
    const saved = await fetch(`${url}/rest/v1/rpc/save_solves`, {
      method: 'POST', headers: auth, body: JSON.stringify({ p_solves: solves, p_expected_user_id: session.user.id }),
    });
    if (!saved.ok) throw new Error(`save_solves refused (${saved.status}): ${await saved.text()}`);
    const back = await fetch(`${url}/rest/v1/solves?select=id&event=eq.cfop`, { headers: auth });
    const count = ((await back.json()) as unknown[]).length;
    console.log(`saved ${await saved.json()} solves; the account has ${count} CFOP solves`);
  } finally {
    await fetch(`${url}/auth/v1/logout?scope=local`, { method: 'POST', headers: auth });
  }
}
