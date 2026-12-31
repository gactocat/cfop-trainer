// Which check runs in which of CI's jobs, the only list of them (docs/ci.md).
// The jobs run side by side, the checks of one job one after another, in this
// order. `scripts/run-ci-job.mts <job>` runs a job, and
// `scripts/verify-ci-jobs.mts` fails on a check that is in no job or in two.

/** A build the checks run against, made anew in every job from its own checkout. */
export type Build = {
  /** The npm script. */
  script: 'build' | 'build:ios:web';
  /** Set for the build, its server and the checks. */
  env?: Record<string, string>;
  /** Where `npm start` serves it. Without one nothing is served (the iOS app's files are in `out`). */
  port?: number;
};

const STAND_IN = { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'stand-in' };
const SIGN_IN = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://stand-in.supabase.test', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'stand-in',
  NEXT_PUBLIC_AUTH_GOOGLE: '1', NEXT_PUBLIC_AUTH_APPLE: '1', NEXT_PUBLIC_POSTHOG_KEY: 'phc_stand_in', NEXT_PUBLIC_INQUIRY_FORM: '1',
};

/** Says what the files are made of, for verify-licenses-bundles.mts. The files themselves stay the same but for a comment. */
const SOURCE_MAPS = { SOURCE_MAPS: '1' };

export const BUILDS = {
  /** The website without accounts. */
  site: { script: 'build', port: 3000 },
  /** With accounts, on a stand-in Supabase in the browser's requests: nothing reaches a real one. */
  accounts: { script: 'build', port: 3100, env: STAND_IN },
  /** The same, every file's URL ending in ?dpl=<deployment>, as on Vercel (docs/offline.md). */
  deployed: { script: 'build', port: 3000, env: { ...STAND_IN, NEXT_DEPLOYMENT_ID: 'dpl_check' } },
  /** Every sign-in on, but no client ID: Google's goes through Supabase. Its check needs port 3000 for itself. */
  'google off': { script: 'build', port: 3001, env: SIGN_IN },
  /** With the client ID: Google's sign-in returns to the site. */
  'google on': { script: 'build', port: 3002, env: { ...SIGN_IN, ...SOURCE_MAPS, NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'stand-in.apps.googleusercontent.com' } },
  /** The iOS app's web files, in `out`. */
  app: { script: 'build:ios:web', env: SOURCE_MAPS },
  /** The same with every sign-in on, for the iOS and the Android app, and a PostHog key that is none (verify-app-errors.mts). */
  'app, accounts': {
    script: 'build:ios:web',
    env: { ...STAND_IN, NEXT_PUBLIC_AUTH_GOOGLE: '1', NEXT_PUBLIC_AUTH_APPLE: '1', NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web.apps.googleusercontent.com', NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID: 'ios.apps.googleusercontent.com', NEXT_PUBLIC_POSTHOG_KEY: 'phc_stand_in' },
  },
} satisfies Record<string, Build>;

/**
 * Checks that run against one build, or against none: a script in scripts/
 * with what it is given (`<site>` is the build's URL), or an npm script.
 */
export type Part = { build?: keyof typeof BUILDS; checks: string[] };

export const JOBS: Record<string, { browsers: boolean; parts: Part[] }> = {
  // What needs no browser. A check of the sources or of quick pure code goes here.
  // Then the account's copy and the sign-in in the apps, as this job has the time for their build.
  static: {
    browsers: true,
    parts: [
      {
        checks: [
          'verify-ci-jobs.mts',
          'npm run lint',
          'npm run typecheck',
          'verify-account-deletion.mts',
          'verify-account-storage.mts',
          'verify-account-merge.mts',
          'verify-account-copy.mts',
          'verify-device-own.mts',
          'verify-case-label-rules.mts',
          'verify-practice-settings.mts',
          'verify-practice.mts',
          'verify-solve.mts',
          'verify-holds.mts',
          'verify-roux-method.mts',
          'verify-cmll-case.mts',
          'verify-x-cross-zbll.mts',
          'verify-algorithm-presets.mts',
          'verify-store-listing.mts',
          'verify-play-listing.mts',
          'verify-app-store-connect.mts',
          'verify-store-images.mts --words',
          'verify-shown-time.mts',
          'verify-flat-cube.mts',
          'verify-stage-algorithm.mts',
          'verify-drills.mts',
          'verify-drills-ll.mts',
          'verify-cross-drills.mts',
          'verify-drills-weakness.mts',
          'verify-visitor-type.mts',
          'verify-sign-up-count.mts',
          'verify-personal-best.mts',
          'verify-solve-analysis.mts',
          'verify-solve-evaluation.mts',
          'verify-prepare-result.mts',
          'verify-stage-skips.mts',
          'verify-stats-cases.mts',
          'verify-app-update.mts',
          'verify-android-back.mts',
          'verify-review-prompt.mts',
          'verify-native-errors.mts',
          'verify-unsupported-cube.mts',
          'verify-inquiry.mts',
          'verify-share-link.mts',
          'verify-share-link-db.mts <pglite>',
          'verify-reports.mts',
          'verify-sample-data.mts',
          'verify-shader-marker.mts',
          'verify-catalog.mts',
          'verify-licenses.mts',
          'verify-play-upload.mts',
          'verify-text-colours.mts',
          'verify-text-sizes.mts',
          'verify-shapes.mts',
          'verify-spacing.mts',
          'verify-dev-notes.mts',
          'verify-dev-note-replies.mts',
          'verify-dev-reset.mts',
          'verify-oll.mts',
          'verify-last-layer-setup.mts',
        ],
      },
      { build: 'app, accounts', checks: ['verify-offline-account.mts out', 'verify-app-sign-in.mts out', 'verify-android-words.mts out', 'verify-app-errors.mts out'] },
      // Last, as the development server writes types of its own that `typecheck` would read.
      { checks: ['verify-next-dev.mts'] },
    ],
  },

  // No browser either: the solvers, how a solve is read and shared, and the
  // smart cube. They compute for long, and some wait out a connection's real
  // time limits, so they have a machine to themselves.
  solves: {
    browsers: false,
    parts: [
      {
        checks: [
          'verify-cfop-solver.mts',
          'verify-optimal-cross.mts',
          'verify-optimal-f2l.mts',
          'verify-optimal-ll.mts',
          'verify-f2l-slot.mts',
          'verify-two-layer-method.mts',
          'verify-solve-modes.mts',
          'verify-solve-link.mts',
          'verify-practice-link.mts',
          'verify-practice-setup.mts',
          'verify-replay-home.mts',
          'verify-smart-cube.mts',
          'verify-smart-cube-protocols.mts',
          'verify-gan-gen4.mts',
          'verify-smart-cube-mac.mts',
          'verify-smart-cube-link.mts',
          'verify-smart-cube-android.mts',
          'verify-cube-trial-log.mts',
        ],
      },
    ],
  },

  // The browser's own translation and the app's languages. And a result's first view, as this job has the time.
  languages: {
    browsers: true,
    parts: [
      {
        build: 'site',
        checks: [
          'verify-translated-page.mts <site> --strict',
          'verify-locale-pages.mts <site>',
          'verify-language-change.mts <site>',
          'verify-one-language.mts <site>',
          'verify-result-first-view.mts <site>',
        ],
      },
    ],
  },

  // The header, what a browser and a crawler fetch, Stats' cases, and the timer's cube turned by hand.
  headers: {
    browsers: true,
    parts: [
      {
        build: 'site',
        checks: [
          'verify-card-images.mts <site>',
          'verify-header-logo.mts <site>',
          'verify-header-labels.mts <site>',
          'verify-solve-header.mts <site>',
          'verify-stats-cases-browser.mts <site>',
          'verify-sw-rsc.mts <site>',
          'verify-deploy-watch.mts <site>',
          'verify-guide-text.mts <site>',
          'verify-turn-cube-browser.mts <site>',
        ],
      },
    ],
  },

  // The list pages and their labels, and Stats' figures.
  lists: {
    browsers: true,
    parts: [
      {
        build: 'site',
        checks: [
          'verify-list-header.mts <site>',
          'verify-stats-records.mts <site>',
          'verify-stats-solves-browser.mts <site>',
          'verify-activity-months.mts <site>',
          'verify-share-cube.mts <site>',
          'verify-case-labels.mts <site>',
        ],
      },
    ],
  },

  // The 3D cubes and the replay, and what is drawn or pressed beside them.
  cubes: {
    browsers: true,
    parts: [
      {
        build: 'site',
        checks: [
          'verify-cube-look.mts <site>',
          'verify-replay-seek.mts <site>',
          'verify-case-playback.mts <site>',
          'verify-hold-area-browser.mts <site>',
          'verify-timer-places.mts <site>',
          'verify-app-store-ways.mts <site>',
        ],
      },
    ],
  },

  // Google's sign-in on the web, with the switch off as the site is built
  // without the client ID, and on. Google, Supabase and PostHog are stand-ins
  // in the browser's requests. Then moves between pages, what is made ahead of a result, and the cube on a record's page.
  'sign-in': {
    browsers: true,
    parts: [
      { build: 'google off', checks: ['verify-google-sign-in.mts <site> --off'] },
      { build: 'google on', checks: ['verify-google-sign-in.mts <site>', 'verify-early-typing.mts <site>', 'verify-licenses-bundles.mts <site> .next/static'] },
      {
        build: 'site',
        checks: [
          'verify-tap-after-back.mts <site> --quick',
          'verify-link-press.mts <site>',
          'verify-flat-player.mts <site>',
          'verify-prepare-result-browser.mts <site>',
          'verify-record-cube-browser.mts <site>',
        ],
      },
    ],
  },

  // Signed-in users, and the component catalog, which only a developer's
  // account opens.
  accounts: {
    browsers: true,
    parts: [
      {
        build: 'deployed',
        checks: [
          'verify-solves-reach-account.mts <site>',
          'verify-hold-timer-browser.mts <site>',
          'verify-sample-data-browser.mts <site>',
          'verify-offline-account.mts <site>',
        ],
      },
      { build: 'accounts', checks: ['verify-catalog-browser.mts <site>', 'verify-dev-note-picture.mts <site>', 'verify-press-wins.mts <site>'] },
    ],
  },

  // The device's own copies, and words in the iOS app's web files. And the short
  // link of a solve and a smart cube's start, as this job has the build for them and the time.
  offline: {
    browsers: true,
    parts: [
      { build: 'deployed', checks: ['verify-account-start-browser.mts <site>', 'verify-offline-pages.mts <site>', 'verify-returning-worker.mts <site>', 'verify-share-link-browser.mts <site>', 'verify-cube-start-browser.mts <site>'] },
      { build: 'app', checks: ['verify-native-intros.mts out', 'verify-no-cube-trial.mts out', 'verify-app-sign-in.mts out --off', 'verify-app-store-ways.mts --app out', 'verify-licenses-bundles.mts --app out'] },
    ],
  },
};

/** The scripts that run twice on purpose, each time given something else. */
export const TWICE: Record<string, string> = {
  'verify-google-sign-in.mts': 'without the client ID (--off) and with it',
  'verify-offline-account.mts': "on the website and on the iOS app's web files",
  'verify-app-store-ways.mts': "on the website and on the iOS app's web files",
  'verify-app-sign-in.mts': 'with the sign-in settings and on a build without them (--off)',
  'verify-licenses-bundles.mts': "on the website and on the iOS app's web files",
};

/** The checks CI does not run, and why. A new check belongs in a job; it comes here only with a reason. */
export const BY_HAND: Record<string, string[]> = {
  'needs the archived iOS app, on a Mac': ['verify-ios-release.mts'],
  'a look at screens in a browser, run after a change to them': [
    'verify-account-autofill.mts',
    'verify-cross-drills-browser.mts',
    'verify-drills-browser.mts',
    'verify-drills-ll-browser.mts',
    'verify-drills-slots-browser.mts',
    'verify-shown-time-browser.mts',
    'verify-solve-evaluation-browser.mts',
  ],
};
