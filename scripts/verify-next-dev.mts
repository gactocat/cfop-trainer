// Run with Node 24:
//   node scripts/verify-next-dev.mts
//
// `next dev` opens the app: the top page, one under a language's folder and
// Stats answer 200. The build says nothing about this, as what is only for
// development is not in it: words.ts once took a language's words from a
// module that also reads node:fs, and every page was an error under `next dev`
// alone while all of CI was green. A page answers only once its browser
// scripts compile too, so no browser is needed.
import { spawn } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';

const PAGES = ['/', '/ja', '/stats'];
const LIMIT_MS = 120_000;

const port = await new Promise<number>((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(0, () => {
    const { port: free } = probe.address() as AddressInfo;
    probe.close(() => resolve(free));
  });
});
// A process group of its own, so that all of it can be stopped.
const server = spawn('npx', ['next', 'dev', '-p', `${port}`], { stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
let log = '';
const ready = new Promise<void>((resolve, reject) => {
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (data: Buffer) => { log += data; if (log.includes('Ready in')) resolve(); });
  server.once('error', reject);
  server.once('close', (code) => reject(new Error(`next dev ended by itself (${code})`)));
});
const stop = () => { try { process.kill(-server.pid!, 'SIGTERM'); } catch { /* It has ended. */ } };
process.once('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1));

const signal = AbortSignal.timeout(LIMIT_MS);
const late = new Promise<never>((_, reject) => { signal.addEventListener('abort', () => reject(new Error(`no answer in ${LIMIT_MS / 1000} s`))); });
try {
  await Promise.race([ready, late]);
  for (const path of PAGES) {
    const response = await fetch(`http://localhost:${port}${path}`, { signal });
    await response.text();
    if (response.status !== 200) throw new Error(`${path} answers ${response.status}`);
  }
  console.log(`ok: next dev opens ${PAGES.join(', ')}`);
  process.exit(0);
} catch (error) {
  console.error(log.slice(0, 4000));
  console.error(`next dev does not open the app: ${(error as Error).message}`);
  process.exit(1);
}
