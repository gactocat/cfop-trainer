// Runs one of CI's jobs (scripts/ci-jobs.mts, docs/ci.md), after `npm ci`:
//   node scripts/run-ci-job.mts <job>
//
// The job's browsers are installed while its first build is made; what the
// installer says follows the build's output in the log. Each is then opened
// once (warm-browsers.mts). From there one thing runs at a time: a build, its
// server, then the checks one after another. The first that fails ends the job
// with an error. Every check's time is a line "check done: ..." in the log,
// which docs/ci.md divides the jobs by.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, openSync, readFileSync, rmSync } from 'node:fs';
import { cpus, homedir } from 'node:os';
import { join } from 'node:path';
import { BUILDS, JOBS, type Build } from './ci-jobs.mts';

const PGLITE = '/tmp/pglite';
const name = process.argv[2];
const job = JOBS[name];
if (!job) { console.error(`No job "${name}". There are: ${Object.keys(JOBS).join(', ')}`); process.exit(2); }

type Env = Record<string, string>;
const over = (child: ChildProcess, what: string) => new Promise<void>((resolve, reject) => {
  child.once('error', reject);
  child.once('close', (code, signal) => code === 0 ? resolve() : reject(new Error(`${what}: ${signal ?? `exit code ${code}`}`)));
});
/** Runs a command to its end; its output goes to the log. */
const run = (command: string[], env?: Env) => over(spawn(command[0], command.slice(1), { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...env } }), command.join(' '));

/** What CI keeps between runs (ci.yml): the browsers' system packages here, the browsers where Playwright puts them. */
const DEBS = join(homedir(), 'browser-debs');
const INSTALL = 'npx playwright install --with-deps chromium webkit';
/**
 * A job's time is counted in two: a download is waited for this long, as the
 * servers at times send very slowly (only where nothing is kept yet) ...
 */
const DOWNLOAD_MINUTES = 18;
/** ... and the builds and checks together have this long, so one that hangs is stopped however long the download took. */
const WORK_MINUTES = 14;

/**
 * Installs the browsers. With everything kept from an earlier run no server is
 * asked: apt installs the kept packages and may not download, and Playwright
 * finds its browsers in place. Else, or where apt does not take those, all is fetched, and
 * kept for the next run (`complete` says that nothing is missing).
 */
const INSTALL_IN_CI = `
  set -e
  mkdir -p ${DEBS}/partial
  echo 'Dir::Cache::Archives "${DEBS}/";' | sudo tee /etc/apt/apt.conf.d/zzz-browser-debs
  if [ -f ${DEBS}/complete ] && sudo apt-get install -y --no-install-recommends --no-download ${DEBS}/*.deb && npx playwright install chromium webkit; then
    echo "browsers: from the cache"
  else
    echo "browsers: fetched"
    ${INSTALL}
    sudo rm -rf ${DEBS}/partial ${DEBS}/lock
    touch ${DEBS}/complete
  fi`;

/** Installs the browsers; `shown` puts what the installer said, and says from then on, in the log. */
function installBrowsers(): { shown: () => Promise<void> } {
  const child = spawn('bash', ['-c', process.env.CI ? INSTALL_IN_CI : INSTALL], { stdio: ['ignore', 'pipe', 'pipe'] });
  let kept: Buffer[] | undefined = [];
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data: Buffer) => { if (kept) kept.push(data); else process.stdout.write(data); });
  const late = new Promise<void>((_, reject) => {
    setTimeout(() => reject(new Error(`the browsers were not installed in ${DOWNLOAD_MINUTES} minutes: this says nothing about the app`)), DOWNLOAD_MINUTES * 60_000).unref();
  });
  const done = Promise.race([over(child, 'installing the browsers'), late]);
  done.catch(() => {}); // Told where `shown` is awaited, after the build.
  return { shown: () => { process.stdout.write(Buffer.concat(kept ?? [])); kept = undefined; return done; } };
}

let left = WORK_MINUTES * 60_000;
let since = 0;
let limit: ReturnType<typeof setTimeout> | undefined;
/** The work's clock runs from here on. */
function startClock() {
  since = performance.now();
  limit = setTimeout(() => {
    console.log(`::error::${name}: the builds and checks took over ${WORK_MINUTES} minutes; the one that ran last is above`);
    process.exit(1);
  }, left);
}
/** It stands still: a download is waited for. */
function stopClock() {
  clearTimeout(limit);
  left -= performance.now() - since;
}

/** Runs something as a group of the log, and gives the seconds it took. */
async function group(title: string, work: () => Promise<void>): Promise<number> {
  console.log(`::group::${title}`);
  const from = performance.now();
  try { await work(); }
  finally { console.log('::endgroup::'); }
  return Math.round((performance.now() - from) / 1000);
}

async function answers(url: string): Promise<boolean> {
  try { return (await fetch(url)).ok; } catch { return false; }
}

/** Serves the build just made, in a process group of its own so that all of it can be stopped. */
async function serve(port: number, env?: Env): Promise<{ site: string; stop: () => Promise<void> }> {
  const site = `http://localhost:${port}`;
  if (await answers(site)) throw new Error(`Something else answers at ${site}: the checks would test that`);
  const log = '/tmp/next-start.log';
  const file = openSync(log, 'w');
  const server: ChildProcess = spawn('npm', ['start', '--', '-p', `${port}`], { stdio: ['ignore', file, file], env: { ...process.env, ...env }, detached: true });
  closeSync(file);
  const ended = new Promise<void>((resolve) => { server.once('close', () => resolve()); server.once('error', () => resolve()); });
  for (let i = 0; i < 60 && server.exitCode === null && !await answers(`${site}/oll`); i++) await new Promise((resolve) => setTimeout(resolve, 1000));
  if (server.exitCode !== null || !await answers(`${site}/oll`)) {
    console.log(readFileSync(log, 'utf8'));
    throw new Error(`The build is not served at ${site}`);
  }
  // The build of this very commit: its id begins with it (next.config.ts).
  const id = await (await fetch(`${site}/api/build`)).text();
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!id.startsWith(commit.slice(0, 12))) throw new Error(`The build served is ${id}, and the commit ${commit}`);
  console.log(`serving build ${id} at ${site}`);
  return {
    site,
    stop: async () => {
      if (server.exitCode === null && server.pid) process.kill(-server.pid);
      await ended;
      for (let i = 0; i < 20 && await answers(site); i++) await new Promise((resolve) => setTimeout(resolve, 250));
      if (await answers(site)) throw new Error(`The server at ${site} did not stop`);
    },
  };
}

const times: [seconds: number, what: string][] = [];
const prepared = (title: string, seconds: number) => { times.push([seconds, `(${title})`]); console.log(`prepared: ${seconds} s  ${title}`); };

async function runJob(): Promise<void> {
  let browsers = job.browsers ? installBrowsers() : undefined;
  let cold = job.browsers;
  for (const { build, checks } of job.parts) {
    const { script, env, port } = (build ? BUILDS[build] : {}) as Partial<Build>;
    if (script) {
      rmSync('.next', { recursive: true, force: true }); // Nothing of the build before it.
      prepared(`build: ${build}`, await group(`Build: ${build}`, () => run(['npm', 'run', script], env)));
    }
    if (browsers) {
      stopClock();
      prepared('waiting for the browsers', await group('Browsers', browsers.shown));
      browsers = undefined;
      startClock();
    }
    if (checks.some((check) => check.includes('<pglite>'))) prepared('PGlite', await group('PGlite, installed outside the app', () => run(['npm', 'install', '--prefix', PGLITE, '--no-save', '@electric-sql/pglite@0.6.4'])));
    const server = port ? await serve(port, env) : undefined;
    try {
      if (cold && server) {
        prepared('opening the browsers once', await group('Browsers opened once', () => run([process.execPath, 'scripts/warm-browsers.mts', server.site])));
        cold = false;
      }
      for (const check of checks) {
        const words = check.replace('<site>', server?.site ?? '').replace('<pglite>', PGLITE).split(' ');
        const command = words[0] === 'npm' ? words : [process.execPath, '--import', './scripts/register-src-alias.mjs', `scripts/${words[0]}`, ...words.slice(1)];
        const seconds = await group(`check: ${words.join(' ')}`, () => run(command, env));
        times.push([seconds, check]);
        console.log(`check done: ${seconds} s  ${check}`);
      }
    } finally { await server?.stop(); }
  }
}

const from = performance.now();
console.log(`machine: ${cpus()[0]?.model.trim()}, ${cpus().length} processors`);
startClock();
try {
  await runJob();
  stopClock();
  console.log(`job done: ${name}, ${times.filter(([, what]) => !what.startsWith('(')).length} checks in ${Math.round((performance.now() - from) / 1000)} s`);
} catch (error) {
  console.log(`::error::${name}: ${(error as Error).message}`);
  process.exit(1);
}
