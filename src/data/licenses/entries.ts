// The open source code and fonts CFOP Trainer ships, the one list behind the
// Licenses page (/licenses) and THIRD_PARTY_NOTICES.md, which
// `node --import ./scripts/register-src-alias.mjs scripts/make-notices.mts`
// writes from it. What ships without an entry fails scripts/verify-licenses.mts
// (docs/licenses.md says how to add one). Read on the server and by scripts
// only: the browser gets what the page shows of it, and on that page alone.
//
// Not here: tools used to build or test only, and what runs on our server
// without being sent to anyone. The share image's fonts are, as they always
// were in the notices.

/** The texts in texts/<id>.txt, without title and copyright lines, by the names shown. In the page's order. */
export const LICENSE_TEXTS = {
  mit: 'MIT License',
  isc: 'ISC License',
  '0bsd': 'BSD Zero Clause License',
  'bsd-2-clause': 'BSD 2-Clause License',
  'bsd-3-clause': 'BSD 3-Clause License',
  'bsd-3-clause-epgsql': 'BSD 3-Clause License (epgsql)',
  'apache-2.0': 'Apache License 2.0',
  'mpl-2.0': 'Mozilla Public License 2.0',
  'ofl-1.1': 'SIL Open Font License 1.1',
} as const;
export type LicenseTextId = keyof typeof LICENSE_TEXTS;

/** The page's groups, in its order (`licenses.group.<id>`), by their names in the notices. */
export const LICENSE_GROUPS = {
  smartCube: 'Smart cubes',
  cube: '3D cubes',
  app: 'Website and app',
  ios: 'iPhone and iPad app',
  android: 'Android app',
  fonts: 'Fonts and icons',
} as const;
export type LicenseGroupId = keyof typeof LICENSE_GROUPS;

export interface LicenseEntry {
  name: string;
  group: LicenseGroupId;
  license: LicenseTextId | readonly LicenseTextId[];
  /** As its licence file writes them. */
  copyright: readonly string[];
  /** Where it is from. */
  url: string;
  /** Where the source of exactly what we ship is, for a licence that asks to say so (MPL). Shown on the page. */
  source?: string;
  /** What we use of it and how, for THIRD_PARTY_NOTICES.md. */
  note?: string;
  /** Its npm packages, as the bundles' source maps name them (or files of one). `next-compiled/<name>` is a copy Next.js brings, `cubing-vendor/<path>` a file cubing.js has from others. */
  packages?: readonly string[];
  /** Its Swift packages, by their identity in Package.resolved. */
  swift?: readonly string[];
  /** Its packages in the Android app: `group:name` or `group:*` as android/app/gradle.lockfile names them, or an npm package Gradle builds. */
  gradle?: readonly string[];
  /** Its fonts, as next/font/google exports them. */
  webFonts?: readonly string[];
  /** Our files that hold its code, are written from it or are made from it, and its files with a notice of their own. */
  files?: readonly string[];
  /** Its licence files at hand, which the check compares with the text and the copyright lines here. */
  licenseFiles?: readonly string[];
}

const SMART_CUBE = 'src/lib/smart-cube';
const CAPACITOR_ANDROID = 'node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor';

export const LICENSE_ENTRIES: readonly LicenseEntry[] = [
  // --- Smart cubes
  {
    name: 'smartcube-web-bluetooth, gan-web-bluetooth',
    group: 'smartCube', license: 'mit',
    copyright: ['Copyright (c) Pau Oliva, https://github.com/poliva', 'Copyright (c) Andy Fedotov, https://github.com/afedotov'],
    url: 'https://github.com/poliva/smartcube-web-bluetooth',
    note: "GAN's protocols are ported from them. The recordings in smartcube-web-bluetooth settled what the descriptions of Giiker's and MoYu's leave open.",
    files: [`${SMART_CUBE}/gan-gen4.ts`, `${SMART_CUBE}/gan-protocols.ts`, `${SMART_CUBE}/giiker.ts`],
    licenseFiles: [`${SMART_CUBE}/LICENSE-smartcube-web-bluetooth.txt`],
  },
  {
    name: 'giiker',
    group: 'smartCube', license: 'mit',
    copyright: ['Copyright (c) 2018 Koki Takahashi'],
    url: 'https://github.com/hakatashi/giiker',
    note: "The reading of a Giiker cube's state is ported from it.",
    files: [`${SMART_CUBE}/giiker.ts`],
    licenseFiles: [`${SMART_CUBE}/LICENSE-giiker.txt`],
  },
  {
    name: 'gocube-protocol',
    group: 'smartCube', license: 'mit',
    copyright: ['Copyright (c) 2020 oddpetersson'],
    url: 'https://github.com/oddpetersson/gocube-protocol',
    note: "GoCube's protocol is written from its description.",
    files: [`${SMART_CUBE}/gocube.ts`],
    licenseFiles: [`${SMART_CUBE}/LICENSE-gocube-protocol.txt`],
  },
  {
    name: 'qiyi_smartcube_protocol',
    group: 'smartCube', license: 'mit',
    copyright: ['Copyright (c) 2026 Simon Schwartz'],
    url: 'https://codeberg.org/Flying-Toast/qiyi_smartcube_protocol',
    note: "QiYi's protocol is written from its description.",
    files: [`${SMART_CUBE}/qiyi.ts`],
    licenseFiles: [`${SMART_CUBE}/LICENSE-qiyi-smartcube-protocol.txt`],
  },

  // --- 3D cubes
  {
    name: 'cubing.js',
    group: 'cube', license: 'mpl-2.0',
    copyright: ['The js.cubing.net team', 'Copyright 2018 Tomas Rokicki.'],
    url: 'https://github.com/cubing/cubing.js',
    source: 'https://github.com/cubing/cubing.js/tree/v0.63.3',
    note: 'Used unchanged. It is offered under MPL-2.0 or GPL-3.0-or-later; we use it under MPL-2.0. Of the code it brings along (its `vendor` folder) only stats.js, below, is in what we ship.',
    packages: ['cubing'],
  },
  {
    name: 'three.js',
    group: 'cube', license: 'mit',
    copyright: ['Copyright © 2010-2024 three.js authors'],
    url: 'https://github.com/mrdoob/three.js',
    packages: ['three'],
    licenseFiles: ['node_modules/three/LICENSE'],
  },
  {
    name: 'stats.js',
    group: 'cube', license: 'mit',
    copyright: ['Copyright (c) 2009-2016 stats.js authors'],
    url: 'https://github.com/mrdoob/stats.js',
    note: 'Part of cubing.js.',
    packages: ['cubing-vendor/mit/three/examples/jsm/libs/stats.modified.module.ts'],
  },

  // --- Website and app
  {
    name: 'React',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) Meta Platforms, Inc. and affiliates.'],
    url: 'https://github.com/facebook/react',
    packages: ['next-compiled/react', 'next-compiled/react-dom', 'next-compiled/scheduler', 'next-compiled/react-server-dom-turbopack'],
    licenseFiles: ['react', 'react-dom', 'scheduler', 'react-server-dom-turbopack'].map((name) => `node_modules/next/dist/compiled/${name}/LICENSE`),
  },
  {
    name: 'Next.js',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2025 Vercel, Inc.'],
    url: 'https://github.com/vercel/next.js',
    note: 'With the runtime of Turbopack.',
    packages: ['next', 'turbopack'],
    licenseFiles: ['node_modules/next/license.md'],
  },
  {
    name: 'Edge Runtime (cookies)',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2024 Vercel, Inc.'],
    url: 'https://github.com/vercel/edge-runtime',
    note: 'Part of Next.js.',
    packages: ['next-compiled/@edge-runtime/cookies'],
  },
  {
    name: 'Node.js (url)',
    group: 'app', license: 'mit',
    copyright: ['Copyright Joyent, Inc. and other Node contributors.'],
    url: 'https://github.com/nodejs/node',
    note: 'Its formatting of URLs, part of Next.js.',
    packages: ['next/src/shared/lib/router/utils/format-url.ts'],
    licenseFiles: ['node_modules/next/dist/esm/shared/lib/router/utils/format-url.js'],
  },
  {
    name: 'buffer',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) Feross Aboukhadijeh, and other contributors.'],
    url: 'https://github.com/feross/buffer',
    note: 'Part of Next.js.',
    packages: ['next-compiled/buffer'],
    licenseFiles: ['node_modules/next/dist/compiled/buffer/LICENSE'],
  },
  {
    name: 'base64-js',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2014 Jameson Little'],
    url: 'https://github.com/beatgammit/base64-js',
    note: 'Part of buffer.',
    packages: ['next-compiled/buffer'],
  },
  {
    name: 'ieee754',
    group: 'app', license: 'bsd-3-clause',
    copyright: ['Copyright 2008 Fair Oaks Labs, Inc.'],
    url: 'https://github.com/feross/ieee754',
    note: 'Part of buffer.',
    packages: ['next-compiled/buffer'],
  },
  {
    name: 'process',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2013 Roman Shtylman <shtylman@gmail.com>'],
    url: 'https://github.com/defunctzombie/node-process',
    note: 'Part of Next.js.',
    packages: ['next-compiled/process'],
    licenseFiles: ['node_modules/next/dist/compiled/process/LICENSE'],
  },
  {
    name: 'core-js',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2014-2024 Denis Pushkarev'],
    url: 'https://github.com/zloirock/core-js',
    note: 'Part of what Next.js has for old browsers.',
    packages: ['next/dist/build/polyfills/polyfill-nomodule.js'],
  },
  {
    name: 'whatwg-fetch',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2014-2016 GitHub, Inc.'],
    url: 'https://github.com/JakeChampion/fetch',
    note: 'Part of what Next.js has for old browsers.',
    packages: ['next/dist/build/polyfills/polyfill-nomodule.js'],
  },
  {
    name: 'object-assign',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)'],
    url: 'https://github.com/sindresorhus/object-assign',
    note: 'Part of what Next.js has for old browsers.',
    packages: ['next/dist/build/polyfills/polyfill-nomodule.js'],
  },
  {
    name: 'fromentries',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) Feross Aboukhadijeh'],
    url: 'https://github.com/feross/fromentries',
    note: 'Part of what Next.js has for old browsers.',
    packages: ['next/dist/build/polyfills/polyfill-module.js'],
  },
  {
    name: 'SWC helpers',
    group: 'app', license: 'apache-2.0',
    copyright: ['Copyright 2024 SWC contributors.'],
    url: 'https://github.com/swc-project/swc',
    packages: ['@swc/helpers'],
    licenseFiles: ['node_modules/@swc/helpers/LICENSE'],
  },
  {
    name: 'tslib',
    group: 'app', license: '0bsd',
    copyright: ['Copyright (c) Microsoft Corporation.'],
    url: 'https://github.com/microsoft/tslib',
    packages: ['tslib'],
    licenseFiles: ['node_modules/tslib/LICENSE.txt'],
  },
  {
    name: 'Tailwind CSS',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) Tailwind Labs, Inc.'],
    url: 'https://github.com/tailwindlabs/tailwindcss',
    note: 'The styles begin with its base styles.',
    packages: ['tailwindcss'],
    licenseFiles: ['node_modules/tailwindcss/LICENSE'],
  },
  {
    name: 'Supabase client libraries',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2020 Supabase'],
    url: 'https://github.com/supabase/supabase-js',
    packages: ['@supabase/supabase-js', '@supabase/auth-js', '@supabase/functions-js', '@supabase/postgrest-js', '@supabase/realtime-js', '@supabase/storage-js', '@supabase/shared'],
    licenseFiles: ['supabase-js', 'auth-js', 'functions-js', 'postgrest-js', 'realtime-js', 'storage-js'].map((name) => `node_modules/@supabase/${name}/LICENSE`),
  },
  {
    name: 'iceberg-js',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2025 Supabase'],
    url: 'https://github.com/supabase/iceberg-js',
    note: "Part of Supabase's libraries.",
    packages: ['iceberg-js'],
    licenseFiles: ['node_modules/iceberg-js/LICENSE'],
  },
  {
    name: 'Phoenix',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2014 Chris McCord'],
    url: 'https://github.com/phoenixframework/phoenix',
    note: "Part of Supabase's libraries.",
    packages: ['@supabase/phoenix'],
    licenseFiles: ['node_modules/@supabase/phoenix/LICENSE.md'],
  },
  {
    name: 'epgsql',
    group: 'app', license: 'bsd-3-clause-epgsql',
    copyright: ['Copyright (c) 2008, Will Glozer', 'Copyright (c) 2011, Anton Lebedevich', 'All rights reserved.'],
    url: 'https://github.com/epgsql/epgsql',
    note: "The reading of PostgreSQL's types in Supabase's libraries is adapted from it.",
    packages: ['@supabase/realtime-js/src/lib/transformers.ts'],
  },
  {
    name: 'modern-screenshot',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2021-present wxm'],
    url: 'https://github.com/qq15725/modern-screenshot',
    packages: ['modern-screenshot'],
    licenseFiles: ['node_modules/modern-screenshot/LICENSE'],
  },
  {
    name: 'Vercel Web Analytics',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2026 Vercel, Inc.'],
    url: 'https://github.com/vercel/analytics',
    packages: ['@vercel/analytics'],
    licenseFiles: ['node_modules/@vercel/analytics/LICENSE'],
  },
  {
    name: 'PostHog',
    group: 'app', license: ['apache-2.0', 'mit'],
    copyright: ['Copyright 2020 Posthog / Hiberly, Inc.', 'Copyright 2015 Mixpanel, Inc.', 'Copyright (c) 2022 PostHog (part of Hiberly Inc)'],
    url: 'https://github.com/PostHog/posthog-js',
    packages: ['posthog-js', '@posthog/core', '@posthog/browser-common', '@posthog/types'],
    licenseFiles: ['node_modules/posthog-js/LICENSE'],
  },
  {
    name: 'TraceKit',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2013 Onur Can Cakmak onur.cakmak@gmail.com and all TraceKit contributors.'],
    url: 'https://github.com/csnover/TraceKit',
    note: 'Part of PostHog.',
    packages: ['@posthog/core/dist/error-tracking/parsers/index.mjs'],
  },
  {
    name: 'Sentry JavaScript SDK',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2012 Functional Software, Inc. dba Sentry'],
    url: 'https://github.com/getsentry/sentry-javascript',
    note: 'Part of PostHog.',
    packages: ['@posthog/core/dist/error-tracking/parsers/index.mjs'],
  },
  {
    name: 'AgentCat TypeScript SDK',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2025 AgentCat, Inc. (formerly MCPcat)'],
    url: 'https://github.com/agentcathq/agentcat-typescript-sdk',
    note: 'Part of PostHog.',
    packages: ['@posthog/core/dist/privacy.mjs'],
  },
  {
    name: 'uuidv7',
    group: 'app', license: 'apache-2.0',
    copyright: ['Copyright 2021-2023 LiosK'],
    url: 'https://github.com/LiosK/uuidv7',
    note: 'Part of PostHog.',
    packages: ['@posthog/browser-common/dist/utils/uuidv7.mjs'],
  },
  {
    name: 'rrweb',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2018 Contributors (https://github.com/rrweb-io/rrweb/graphs/contributors) and SmartX Inc.'],
    url: 'https://github.com/rrweb-io/rrweb',
    note: 'Part of PostHog.',
    packages: ['rrweb'],
  },
  {
    name: 'base64-arraybuffer',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2012 Niklas von Hertzen'],
    url: 'https://github.com/niklasvh/base64-arraybuffer',
    note: 'Part of rrweb.',
    packages: ['rrweb'],
  },
  {
    name: 'error-stack-parser, stackframe',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2017 Eric Wendelin and other contributors'],
    url: 'https://github.com/stacktracejs/error-stack-parser',
    note: 'Part of rrweb.',
    packages: ['rrweb'],
  },
  {
    name: 'fflate',
    group: 'app', license: 'mit',
    copyright: ['Copyright (c) 2020 Arjun Barrett'],
    url: 'https://github.com/101arrowz/fflate',
    note: 'Part of PostHog.',
    packages: ['fflate'],
    licenseFiles: ['node_modules/posthog-js/node_modules/fflate/LICENSE'],
  },
  {
    name: 'DOMPurify',
    group: 'app', license: 'apache-2.0',
    copyright: ['(c) Cure53 and other contributors'],
    url: 'https://github.com/cure53/DOMPurify',
    note: 'Part of PostHog. It is offered under MPL-2.0 or Apache-2.0; we use it under Apache-2.0.',
    packages: ['dompurify'],
    licenseFiles: ['node_modules/dompurify/LICENSE'],
  },

  // --- iPhone and iPad app
  {
    name: 'Capacitor',
    group: 'ios', license: 'mit',
    copyright: ['Copyright (c) 2017-present Drifty Co.', 'Copyright (c) 2022-present Drifty Co.'],
    url: 'https://github.com/ionic-team/capacitor',
    packages: ['@capacitor/core'],
    swift: ['capacitor-swift-pm'],
    licenseFiles: ['node_modules/@capacitor/core/LICENSE', 'node_modules/@capacitor/ios/LICENSE'],
  },
  {
    name: 'Apache Cordova',
    group: 'ios', license: 'apache-2.0',
    copyright: ['Copyright 2012 The Apache Software Foundation', 'This product includes software developed at The Apache Software Foundation (http://www.apache.org/).'],
    url: 'https://github.com/apache/cordova-ios',
    note: 'Part of Capacitor (Cordova.framework), changed by it.',
    swift: ['capacitor-swift-pm'],
    files: ['node_modules/@capacitor/ios/CapacitorCordova/'],
  },
  {
    name: 'Capacitor plugins (App, Haptics, Network, Preferences, Share)',
    group: 'ios', license: 'mit',
    copyright: ['Copyright 2020-present Ionic (https://ionic.io)'],
    url: 'https://github.com/ionic-team/capacitor-plugins',
    packages: ['@capacitor/app', '@capacitor/haptics', '@capacitor/network', '@capacitor/preferences', '@capacitor/share'],
    swift: ['@capacitor/app', '@capacitor/haptics', '@capacitor/network', '@capacitor/preferences', '@capacitor/share'],
    licenseFiles: ['app', 'haptics', 'network', 'preferences', 'share'].map((name) => `node_modules/@capacitor/${name}/LICENSE`),
  },
  {
    name: 'Reachability.swift',
    group: 'ios', license: 'bsd-2-clause',
    copyright: ['Copyright (c) 2014, Ashley Mills', 'All rights reserved.'],
    url: 'https://github.com/ashleymills/Reachability.swift',
    note: "Part of Capacitor's Network plugin.",
    swift: ['@capacitor/network'],
    files: ['node_modules/@capacitor/network/ios/Sources/NetworkPlugin/Reachability.swift'],
    licenseFiles: ['node_modules/@capacitor/network/ios/Sources/NetworkPlugin/Reachability.swift'],
  },
  {
    name: 'Capacitor Filesystem, IONFilesystemLib, Synapse',
    group: 'ios', license: 'mit',
    copyright: ['Copyright (c) 2025 Ionic'],
    url: 'https://github.com/ionic-team/capacitor-filesystem',
    note: 'IONFilesystemLib is from https://github.com/ionic-team/ion-ios-filesystem.',
    packages: ['@capacitor/filesystem', '@capacitor/synapse'],
    swift: ['@capacitor/filesystem', 'ion-ios-filesystem'],
    licenseFiles: ['node_modules/@capacitor/filesystem/LICENSE', 'node_modules/@capacitor/synapse/LICENSE.md'],
  },
  {
    name: 'Capacitor Bluetooth Low Energy',
    group: 'ios', license: 'mit',
    copyright: ['Copyright (c) 2021 Capacitor plugin for Bluetooth Low Energy'],
    url: 'https://github.com/capacitor-community/bluetooth-le',
    packages: ['@capacitor-community/bluetooth-le'],
    swift: ['@capacitor-community/bluetooth-le'],
    licenseFiles: ['node_modules/@capacitor-community/bluetooth-le/LICENSE'],
  },

  // --- The Android app's native parts
  {
    name: 'Capacitor for Android',
    group: 'android', license: 'mit',
    copyright: ['Copyright (c) 2017-present Drifty Co.'],
    url: 'https://github.com/ionic-team/capacitor',
    gradle: ['@capacitor/android'],
    licenseFiles: ['node_modules/@capacitor/android/LICENSE'],
  },
  {
    name: 'Capacitor plugins for Android (App, Haptics, Network, Preferences, Share)',
    group: 'android', license: 'mit',
    copyright: ['Copyright 2020-present Ionic (https://ionic.io)'],
    url: 'https://github.com/ionic-team/capacitor-plugins',
    gradle: ['@capacitor/app', '@capacitor/haptics', '@capacitor/network', '@capacitor/preferences', '@capacitor/share'],
    licenseFiles: ['app', 'haptics', 'network', 'preferences', 'share'].map((name) => `node_modules/@capacitor/${name}/LICENSE`),
  },
  {
    name: 'Capacitor Filesystem, IONFilesystemLib for Android',
    group: 'android', license: 'mit',
    copyright: ['Copyright (c) 2025 Ionic'],
    url: 'https://github.com/ionic-team/capacitor-filesystem',
    note: 'IONFilesystemLib is from https://github.com/ionic-team/ion-android-filesystem.',
    gradle: ['@capacitor/filesystem', 'io.ionic.libs:ionfilesystem-android'],
    licenseFiles: ['node_modules/@capacitor/filesystem/LICENSE'],
  },
  {
    name: 'Capacitor Bluetooth Low Energy for Android',
    group: 'android', license: 'mit',
    copyright: ['Copyright (c) 2021 Capacitor plugin for Bluetooth Low Energy'],
    url: 'https://github.com/capacitor-community/bluetooth-le',
    gradle: ['@capacitor-community/bluetooth-le'],
    licenseFiles: ['node_modules/@capacitor-community/bluetooth-le/LICENSE'],
  },
  {
    name: 'Apache Cordova for Android',
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright 2015-2020 The Apache Software Foundation', 'This product includes software developed at The Apache Software Foundation (http://www.apache.org/).'],
    url: 'https://github.com/apache/cordova-android',
    gradle: ['org.apache.cordova:framework'],
  },
  {
    name: 'react-native-image-crop-picker',
    group: 'android', license: 'mit',
    copyright: ['Copyright (c) 2017 Ivan Pusic'],
    url: 'https://github.com/ivpusic/react-native-image-crop-picker',
    note: "Part of Capacitor's Android library (FileUtils.java).",
    files: [`${CAPACITOR_ANDROID}/FileUtils.java`],
  },
  {
    name: 'Android Open Source Project, Google WebView samples',
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright (C) 2006 The Android Open Source Project', 'Copyright 2015 Google Inc. All rights reserved.'],
    url: 'https://github.com/google/webview-local-server',
    note: "Parts of Capacitor's Android library (UriMatcher.java, WebViewLocalServer.java), changed by it.",
    files: [`${CAPACITOR_ANDROID}/UriMatcher.java`, `${CAPACITOR_ANDROID}/WebViewLocalServer.java`],
  },
  {
    name: 'Chromium',
    group: 'android', license: 'bsd-3-clause',
    copyright: ['Copyright 2012 The Chromium Authors. All rights reserved.', 'Copyright 2015 The Chromium Authors. All rights reserved.'],
    url: 'https://www.chromium.org/',
    note: "Part of Capacitor's Android library (AndroidProtocolHandler.java), and what Google Play services' client libraries have of it.",
    files: [`${CAPACITOR_ANDROID}/AndroidProtocolHandler.java`],
  },
  {
    name: 'AndroidX',
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright (C) The Android Open Source Project'],
    url: 'https://github.com/androidx/androidx',
    gradle: ['androidx.*'],
  },
  {
    name: 'Kotlin, kotlinx (coroutines, atomicfu, serialization), JetBrains annotations',
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright 2010-2024 JetBrains s.r.o and respective authors and developers', 'Copyright 2000-2020 JetBrains s.r.o. and Kotlin Programming Language contributors.', 'Copyright 2000-2021 JetBrains s.r.o.'],
    url: 'https://github.com/JetBrains/kotlin',
    gradle: ['org.jetbrains.kotlin:*', 'org.jetbrains.kotlinx:*', 'org.jetbrains:annotations'],
  },
  {
    name: 'JSpecify',
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright 2018-2022 The JSpecify Authors.'],
    url: 'https://github.com/jspecify/jspecify',
    gradle: ['org.jspecify:jspecify'],
  },
  {
    name: 'Guava',
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright (C) 2007 The Guava Authors'],
    url: 'https://github.com/google/guava',
    gradle: ['com.google.guava:listenablefuture'],
  },
  // Google's client libraries are under terms of its own, not on this page (verify-licenses.mts,
  // NOT_OPEN). What they have of others is, as third_party_licenses.txt in each of them lists it.
  {
    name: "Open source code in Google Play services' client libraries (Error Prone, Dagger, Auto, Tink, HighwayHash, J2ObjC and JsInterop annotations, JSR 250, JSR 330)",
    group: 'android', license: 'apache-2.0',
    copyright: ['Copyright The Error Prone Authors', 'Copyright 2012 The Dagger Authors', 'Copyright 2012 Google LLC', 'Copyright 2012-2017 Google Inc.', 'Copyright (C) 2009 The JSR-330 Expert Group'],
    url: 'https://developers.google.com/android/guides/opensource',
  },
  {
    name: 'Protocol Buffers',
    group: 'android', license: 'bsd-3-clause',
    copyright: ['Copyright 2008 Google Inc.  All rights reserved.'],
    url: 'https://github.com/protocolbuffers/protobuf',
    note: "In Google Play services' client libraries.",
  },
  {
    name: 'JSR 305 annotations',
    group: 'android', license: 'bsd-3-clause',
    copyright: ['Copyright (c) 2007-2009, JSR305 expert group', 'All rights reserved.'],
    url: 'https://github.com/findbugsproject/findbugs',
    note: "In Google Play services' client libraries.",
  },
  {
    name: 'Animal Sniffer annotations',
    group: 'android', license: 'mit',
    copyright: ['Copyright (c) 2008 Kohsuke Kawaguchi and codehaus.org.'],
    url: 'https://github.com/mojohaus/animal-sniffer',
    note: "In Google Play services' client libraries.",
  },
  {
    name: 'Checker Framework annotations',
    group: 'android', license: 'mit',
    copyright: ['Copyright 2004-present by the Checker Framework developers'],
    url: 'https://github.com/typetools/checker-framework',
    note: "In Google Play services' client libraries.",
  },

  // --- Fonts and icons
  {
    name: 'Lucide',
    group: 'fonts', license: 'isc',
    copyright: ['Copyright (c) 2026 Lucide Icons and Contributors'],
    url: 'https://github.com/lucide-icons/lucide',
    note: 'Some of the icons (settings, shuffle, Bluetooth, colours and others) are its drawings, a few of them changed. They are written into the components as SVG paths.',
    files: ['src/components/ShuffleIcon.tsx'],
  },
  {
    name: 'Feather',
    group: 'fonts', license: 'mit',
    copyright: ['Copyright (c) 2013-present Cole Bemis'],
    url: 'https://github.com/feathericons/feather',
    note: 'Some of the icons (link, share, check and others) are its drawings, a few of them changed, some by way of Lucide.',
  },
  {
    name: 'Geist, Geist Mono',
    group: 'fonts', license: 'ofl-1.1',
    copyright: ['Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)'],
    url: 'https://github.com/vercel/geist-font',
    note: "The website's and the app's text, from Google Fonts (`next/font/google`). The server draws a solve's share image with fonts cut from them (`src/fonts/share/`, `scripts/share-image-fonts.py`): Geist 1.800 and Geist Mono 1.701 at the weights the image uses, Latin-1 only. The copyright and licence are kept in their name tables.",
    webFonts: ['Geist', 'Geist_Mono'],
    files: ['src/fonts/share/Geist-400.ttf', 'src/fonts/share/Geist-500.ttf', 'src/fonts/share/Geist-600.ttf', 'src/fonts/share/Geist-800.ttf', 'src/fonts/share/GeistMono-400.ttf', 'src/fonts/share/GeistMono-500.ttf', 'src/fonts/share/GeistMono-600.ttf'],
  },
  {
    name: 'Roboto',
    group: 'fonts', license: 'ofl-1.1',
    copyright: ['Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)'],
    url: 'https://github.com/googlefonts/roboto-classic',
    note: "The words on Google's sign-in button, from Google Fonts (`next/font/google`).",
    webFonts: ['Roboto'],
  },
  {
    name: 'DSEG',
    group: 'fonts', license: 'ofl-1.1',
    copyright: ['Copyright (c) 2017, keshikan (http://www.keshikan.net), with Reserved Font Name "DSEG".'],
    url: 'https://www.keshikan.net/fonts-e.html',
    note: "The big timer's face (`src/fonts/timer-segments.woff2`) is made from DSEG7 Classic Bold and DSEG14 Classic Bold, version 0.46, by keshikan. It keeps only the characters the timer shows (`0-9 . : - + D N F`), so it is a Modified Version under the licence and, \"DSEG\" being a Reserved Font Name, is named Timer Segments (`scripts/timer-font.py`). The copyright and licence are kept in its name table.",
    files: ['src/fonts/timer-segments.woff2', 'src/fonts/share/TimerSegments-700.ttf'],
  },
  {
    name: 'Mona Sans',
    group: 'fonts', license: 'ofl-1.1',
    copyright: ['Copyright 2022 The Mona Sans Project Authors (https://github.com/github/mona-sans), with Reserved Font Name "Mona"'],
    url: 'https://github.com/github/mona-sans',
    note: "The word Trainer in the app's name (`src/components/BrandName.tsx`) is drawn from the outlines of Mona Sans (width 125, weight 600), shaped with HarfBuzz and kept as SVG paths. The font itself is not shipped.",
    files: ['src/components/BrandName.tsx'],
  },
  {
    name: 'Noto Sans JP, Noto Sans SC, Noto Sans TC',
    group: 'fonts', license: 'ofl-1.1',
    copyright: ["(c) 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'."],
    url: 'https://github.com/notofonts/noto-cjk',
    note: "The Japanese and Chinese text of a solve's share image, which the server draws (`src/fonts/share/`, `scripts/share-image-fonts.py`): 2.004 from Google Fonts at weight 400, only the characters the image can have. The copyright and licence are kept in their name tables.",
    files: ['src/fonts/share/NotoSansJP-400.ttf', 'src/fonts/share/NotoSansSC-400.ttf', 'src/fonts/share/NotoSansTC-400.ttf'],
  },
  {
    name: 'Noto Sans Thai',
    group: 'fonts', license: 'ofl-1.1',
    copyright: ['Copyright 2022 The Noto Project Authors (https://github.com/notofonts/thai)'],
    url: 'https://github.com/notofonts/thai',
    note: "The Thai text of a solve's share image: 2.002 from Google Fonts at weight 500, the Thai letters, with glyphs added that put a letter's marks together. The copyright and licence are kept in its name table.",
    files: ['src/fonts/share/NotoSansThai-500.ttf'],
  },
];
