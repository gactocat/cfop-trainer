import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { PATH_LOCALES, PATH_SEGMENTS } from "./src/i18n/path-locales";
import { wordFiles, writeWordFiles } from "./src/i18n/word-files";
import { writeOfflineFiles } from "./src/lib/offline-files";

// The commit the app is built from, for developer mode's notes: Vercel's,
// else the checkout's (iOS builds), marked under `next dev`, whose code may
// differ from it.
function appVersion(phase: string): string {
  let sha = process.env.VERCEL_GIT_COMMIT_SHA ?? '';
  if (!sha) {
    try { sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
    catch { sha = 'unknown'; }
  }
  return phase === PHASE_DEVELOPMENT_SERVER ? `${sha}-dev` : sha;
}

// One id per build, in the browser's code and in /api/build, so an open tab
// can tell a newer build is out (lib/deploy-watch.ts). Vercel's deployment
// id, else the commit and the time; kept in the environment so every process
// of one build reads the same.
function buildId(phase: string): string {
  process.env.APP_BUILD_ID ??= process.env.VERCEL_DEPLOYMENT_ID || `${appVersion(phase).slice(0, 12)}-${Date.now().toString(36)}`;
  return process.env.APP_BUILD_ID;
}

// The app's card images' content, for their URLs' query (lib/site-metadata.ts):
// a changed image gets a new URL, as Next.js gives the ones it links itself.
function cardImageVersion(): string {
  const hash = createHash('sha256');
  for (const name of ['opengraph-image.png', 'twitter-image.png']) hash.update(readFileSync(`${import.meta.dirname}/src/app/${name}`));
  return hash.digest('hex').slice(0, 12);
}

/** The folders of what draws a shared solve's card and what it is drawn from. */
const CARD_FOLDERS = ['src/lib/share-image', 'src/fonts/share', 'src/images/share-cube'];

// How shared links' cards are drawn, for their address
// (lib/share-image/card-address.ts): a changed drawing gets a new one.
function solveCardVersion(): string {
  const hash = createHash('sha256');
  const read = (path: string) => hash.update(readFileSync(`${import.meta.dirname}/${path}`));
  for (const folder of CARD_FOLDERS) for (const name of readdirSync(`${import.meta.dirname}/${folder}`).sort()) if (!name.startsWith('.')) read(`${folder}/${name}`);
  read('public/logo.svg');
  return hash.digest('hex').slice(0, 8);
}

export default function nextConfig(phase: string): NextConfig {
  const nativeApp = process.env.CAPACITOR_BUILD === '1';
  return {
    // For CI's look at what the files are made of (scripts/verify-licenses-bundles.mts), never for a release.
    productionBrowserSourceMaps: process.env.SOURCE_MAPS === '1',
    // Files with an extra extension exist only in some builds; the others
    // ignore them. `page.dev.tsx` (development tools such as /dev/gan-i4) is
    // only under `next dev`. `route.web.ts` (server routes such as
    // /api/supabase-keepalive) is left out of the iOS static export, which
    // cannot run a server; so is `page.web.tsx` (a shared solve's page, /s,
    // drawn on request for its link's card).
    pageExtensions: [
      ...(phase === PHASE_DEVELOPMENT_SERVER ? ['dev.tsx'] : []),
      ...(nativeApp ? [] : ['web.ts', 'web.tsx']),
      'tsx', 'ts', 'jsx', 'js',
    ],
    // The trial flag is named even when unset, so its code goes from every other build (lib/smart-cube/cube-trial.ts).
    env: { NEXT_PUBLIC_CUBE_TRIAL: nativeApp && process.env.NEXT_PUBLIC_CUBE_TRIAL === '1' ? '1' : '', NEXT_PUBLIC_APP_VERSION: appVersion(phase), NEXT_PUBLIC_BUILD_ID: buildId(phase), CARD_IMAGE_VERSION: cardImageVersion(), SOLVE_CARD_VERSION: solveCardVersion(), WORD_FILES: JSON.stringify(phase === PHASE_DEVELOPMENT_SERVER ? {} : wordFiles()), WORD_FILES_QUERY: process.env.NEXT_DEPLOYMENT_ID ? `?dpl=${process.env.NEXT_DEPLOYMENT_ID}` : '' },
    // Each language's words, fetched by those who read it (src/i18n/words.ts;
    // `next dev` writes no such files, so WORD_FILES names none there);
    // on the website also what the pages kept for offline use load later (public/sw.js).
    compiler: {
      runAfterProductionCompile: async ({ distDir }: { distDir: string }) => {
        writeWordFiles(distDir);
        if (!nativeApp) writeOfflineFiles(distDir);
      },
    },
    ...(nativeApp ? {
      output: 'export',
      trailingSlash: true,
      images: { unoptimized: true },
    } : {
      // The share image's fonts, logo and cube, read from disk when it is drawn.
      outputFileTracingIncludes: Object.fromEntries(['/api/share-image', '/api/solve-card'].map((route) => [route, ['./src/fonts/share/*', './src/images/share-cube/*', './public/logo.svg']])),
      // The versions the iOS app asks for (docs/app-store/updates.md): read
      // by the app from its own origin, and changed within minutes.
      async headers() {
        return [{
          source: '/app-config.json',
          headers: [
            { key: 'Cache-Control', value: 'public, max-age=300, must-revalidate' },
            { key: 'Access-Control-Allow-Origin', value: '*' },
          ],
        },
        // The public pages' copies in other languages (lib/locale-path.ts), whose
        // HTML keeps the root layout's lang="en" (app/[locale]/layout.web.tsx).
        ...PATH_LOCALES.flatMap((locale) => [`/${PATH_SEGMENTS[locale]}`, `/${PATH_SEGMENTS[locale]}/:path*`].map((source) => ({ source, headers: [{ key: 'Content-Language', value: locale }] })))];
      },
      // A solve's stages had pages of their own, under the result and under
      // the solve's page in the records; the solve's page now takes the cube
      // to each stage itself. The query (the solve's id) is passed on. The
      // static export cannot redirect, and the app opens no web links.
      async redirects() {
        return ['/solve/:mode/stage', '/solve/:mode/records/detail/stage'].map((source) => ({
          source,
          destination: '/solve/:mode/records/detail',
          permanent: true,
        }));
      },
    }),
  };
}
