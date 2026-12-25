// Built into the website by next.config.ts, once its files are compiled: which
// files the pages kept for offline use (public/sw.js, docs/offline.md) load
// later than their HTML names them. Turbopack writes those names into the file
// that loads them, so the list goes by the files' content alone.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What only the files wanted offline contain; everything else loaded later (analytics, sharing, developer mode) is left out. */
const WANTED = {
  'cubing.js and its 3x3x3': 'CubePGPuzzleLoader',
  'cubing.js\'s model of a cube': 'KTransformation',
  'three.js, which draws the 3D cube': 'WebGLRenderer',
  'the cube drawn flat without WebGL': 'FLAT_STICKER',
};
/** cubing.js's maker of other puzzles, which has the model of a cube too (21 kB, not used for a 3x3x3). */
const UNWANTED = 'Bad length in perm gen';
const WORKER = 'turbopack-worker';
/** The worker that makes scrambles and practice setups; the other one is the Stats page's. */
const SCRAMBLE_WORKER = 'scramble-worker';
const URL_FOLDER = '/_next/';

export interface OfflineFiles {
  /** Every script and style of the build. */
  all: string[];
  /** By a file's name: the wanted files it loads later, and those they load. */
  later: Record<string, string[]>;
}

export function offlineFiles(distDir: string): OfflineFiles {
  const folder = join(distDir, 'static', 'chunks');
  const names = readdirSync(folder).filter((name) => /\.(?:js|css)$/.test(name)).map((name) => `static/chunks/${name}`).sort();
  const text = new Map(names.map((name) => [name, readFileSync(join(distDir, name), 'utf8')]));
  const markers = Object.values(WANTED);
  const wanted = (name: string) => markers.some((marker) => text.get(name)?.includes(marker)) && !text.get(name)?.includes(UNWANTED);

  const direct = (name: string): string[] => {
    const source = text.get(name) ?? '';
    if (name.endsWith('.css')) return [...source.matchAll(/url\(\.\.\/(media\/[^)"']+\.p\.[^)"'?]+\.woff2)[^)]*\)/g)].map(([, font]) => `static/${font}`);
    const lists = [...source.matchAll(/\[(?:"static\/chunks\/[^"]+\.js",?)+\]/g)].map(({ 0: list, index }) => {
      const files = JSON.parse(list) as string[];
      const loader = new RegExp(`"(static/chunks/${WORKER}[^"]*\\.js)",$`).exec(source.slice(Math.max(0, index - 200), index))?.[1];
      if (loader) return source.includes(SCRAMBLE_WORKER) ? [loader, ...files] : [];
      return files.some(wanted) ? files : [];
    });
    return lists.flat();
  };

  const later: Record<string, string[]> = {};
  for (const name of names) {
    const found = new Set<string>();
    const add = (from: string) => { for (const file of direct(from)) if (file !== name && !found.has(file)) { found.add(file); add(file); } };
    add(name);
    if (found.size > 0) later[`${URL_FOLDER}${name}`] = [...found].map((file) => `${URL_FOLDER}${file}`);
  }
  const listed = new Set(Object.values(later).flat());
  const missing = Object.entries(WANTED).filter(([, marker]) => ![...listed].some((name) => text.get(name.slice(URL_FOLDER.length))?.includes(marker))).map(([what]) => what);
  if (![...listed].some((name) => name.includes(WORKER))) missing.push('the scramble worker');
  // Told, not thrown: the site works without; scripts/verify-offline-pages.mts fails.
  if (missing.length > 0) console.warn(`Offline pages: not found among the build's files: ${missing.join('; ')} (src/lib/offline-files.ts)`);
  return { all: names.map((name) => `${URL_FOLDER}${name}`), later };
}

export function writeOfflineFiles(distDir: string) {
  writeFileSync(join(distDir, 'static', 'offline-files.json'), JSON.stringify(offlineFiles(distDir)));
}
