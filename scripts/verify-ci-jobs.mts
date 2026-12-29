// Run with Node 24:
//   node scripts/verify-ci-jobs.mts
//
// Every check runs in CI, once (scripts/ci-jobs.mts, docs/ci.md): each
// scripts/verify-*.mts, and `npm run lint` and `typecheck`, is in exactly one
// job, or among those run by hand with a reason. A check in no job, in two, or
// twice in one fails, but the scripts that run twice on purpose, each time
// given something else. So do a name with no script behind it, a check that
// needs a build and has none, a browser check in a job without browsers, and a
// workflow (.github/workflows/ci.yml) that does not run exactly the list's
// jobs, or lets one fail unseen.
import { readdirSync, readFileSync } from 'node:fs';
import { BUILDS, BY_HAND, JOBS, TWICE, type Build } from './ci-jobs.mts';

const wrong: string[] = [];
const scripts = readdirSync('scripts').filter((name) => /^verify-.*\.m?[jt]s$/.test(name));
const wanted = [...scripts, 'npm run lint', 'npm run typecheck'];
/** Checks that load Playwright and, given this, open no browser. */
const NO_BROWSER = ['verify-store-images.mts --words'];
/** A check without what it is given: its script, or the npm script. */
const nameOf = (check: string) => check.startsWith('npm run ') ? check : check.split(' ')[0];

const placed = new Map<string, { check: string; job: string; build: string }[]>();
for (const [job, { browsers, parts }] of Object.entries(JOBS)) {
  for (const { build, checks } of parts) {
    const { port } = (build ? BUILDS[build] : {}) as Partial<Build>;
    for (const check of checks) {
      const name = nameOf(check);
      placed.set(name, [...placed.get(name) ?? [], { check, job, build: build ?? 'no build' }]);
      if (!wanted.includes(name)) wrong.push(`${name} (job ${job}): there is no such check`);
      if (check.includes('<site>') !== (port !== undefined)) wrong.push(`${check} (job ${job}): ${port ? 'its build is served, and it is not given <site>' : 'it is given <site>, and its build is not served'}`);
      if (!browsers && !NO_BROWSER.includes(check) && scripts.includes(name) && /^import (?!type).* from 'playwright'/m.test(readFileSync(`scripts/${name}`, 'utf8'))) wrong.push(`${name} (job ${job}): the job has no browsers`);
      if (check.split(' ').includes('out') && !(build && BUILDS[build].script === 'build:ios:web')) wrong.push(`${check} (job ${job}): it reads the iOS app's files, and the job's build does not make them`);
    }
  }
}

const byHand = Object.values(BY_HAND).flat();
for (const name of wanted) {
  const places = placed.get(name) ?? [];
  const where = places.map(({ job }) => job).join(' and ');
  if (byHand.includes(name)) {
    if (places.length) wrong.push(`${name}: in ${where}, and in BY_HAND`);
  } else if (!places.length) {
    wrong.push(`${name}: in no job. Add it to one in scripts/ci-jobs.mts (docs/ci.md)`);
  } else if (name in TWICE) {
    if (places.length !== 2 || places[0].check === places[1].check) wrong.push(`${name}: in TWICE (${TWICE[name]}), so it runs twice, each time given something else; it is in ${where}`);
  } else if (places.length > 1) {
    wrong.push(`${name}: ${places.length} times, in ${where}`);
  }
}
for (const name of [...byHand, ...Object.keys(TWICE)]) if (!scripts.includes(name)) wrong.push(`${name}: in BY_HAND or TWICE, and there is no such script`);
for (const name of byHand) if (byHand.indexOf(name) !== byHand.lastIndexOf(name)) wrong.push(`${name}: twice in BY_HAND`);

const workflow = readFileSync('.github/workflows/ci.yml', 'utf8').replace(/^\s*#.*$/gm, '');
const matrix = /^ +job: \[([^\]]*)\]$/m.exec(workflow)?.[1].split(',').map((job) => job.trim()) ?? [];
if (matrix.toSorted().join() !== Object.keys(JOBS).toSorted().join()) wrong.push(`ci.yml runs the jobs ${matrix.join(', ') || '(none)'}; the list has ${Object.keys(JOBS).join(', ')}`);
if (!workflow.includes('scripts/run-ci-job.mts ${{ matrix.job }}')) wrong.push('ci.yml does not run scripts/run-ci-job.mts');
if (/continue-on-error|\bif:|\|\|/.test(workflow)) wrong.push('ci.yml: a step that may be left out or fail unseen');

if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
const all = [...placed.values()].flat().length;
console.log(`ci jobs: ${all} checks in ${Object.keys(JOBS).length} jobs, each in one; ${byHand.length} are run by hand`);
