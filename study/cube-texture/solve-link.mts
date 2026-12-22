// Prints a shared-solve link (/s?d=...) for one of seed-review-solves' cube-timed solves.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
const tmp = mkdtempSync(join(tmpdir(), 'study-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
const solves = JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8')) as SolveRecord[];
rmSync(tmp, { recursive: true, force: true });
const solve = solves.find((s) => s.timer === 'cube' && !s.penalty)!;
console.log(`/s?d=${encodeSolveLink(solve)}`);
