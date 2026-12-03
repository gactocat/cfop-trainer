import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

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

export default function nextConfig(phase: string): NextConfig {
  const nativeApp = process.env.CAPACITOR_BUILD === '1';
  return {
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
    env: { NEXT_PUBLIC_APP_VERSION: appVersion(phase) },
    ...(nativeApp ? {
      output: 'export',
      trailingSlash: true,
      images: { unoptimized: true },
    } : {
      // The share image's fonts and logo, read from disk when it is drawn.
      outputFileTracingIncludes: Object.fromEntries(['/api/share-image', '/api/solve-card'].map((route) => [route, ['./src/fonts/share/*', './public/logo.svg']])),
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
