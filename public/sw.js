// Minimal service worker for PLL Manager.
// Strategy: stale-while-revalidate for navigations and static assets, so the
// app loads instantly from cache and the network refresh updates the cache
// for next time. Account traffic must never enter the offline cache, and
// Vercel's own scripts and endpoints go straight to the network: Web Analytics
// is served from /_vercel/insights/ or, once enabled for the project, from a
// per-project path such as /<hash>/script.js.
//
// Web Workers are network-first. Turbopack starts a worker from one loader
// whose URL names the worker's chunks after a '#'; the cache matches URLs
// without it, so a cached loader from an earlier deploy would answer, the
// worker would take that response's URL as its own and load the earlier
// deploy's code (the scramble worker making the wrong kind of scramble).
//
// The router's RSC requests (`?_rsc=`, header `RSC: 1`) are never cached or
// answered from the cache. Their URLs stay the same across deploys, so a
// cached payload from an earlier deploy would be read first; reading it
// loads that deploy's chunks, whose modules keep their ids, and their code
// stays in the tab even after Next.js turns the payload down for its build
// id. A page then ran an earlier deploy's PllDetail against the current
// CaseDetail and threw (2026-12-11 on /oll/OLL-10, 2026-12-12 on /pll/Ua).
//
// Offline, a page that is not here is never answered with another page under
// its URL. A public page has a copy in each language (docs/i18n.md), and only
// the ones opened are here: another language's copy is redirected to (the app
// shows it in the language chosen), else the top page, each at its own URL.
//
// The pages people start from offline are kept ahead, whole, in a cache of
// their own (keepNext below, docs/offline.md): lib/offline-pages.ts says
// when, once the page is quiet, and each word from it fetches one file at most.

const CACHE_NAME = 'pll-manager-v12';
const APP_SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/logo.svg'];
// The languages' folders: PATH_SEGMENTS in src/i18n/path-locales.ts
// (scripts/verify-language-change.mts compares the two).
const LANGUAGE_FOLDERS = ['de', 'es', 'fr', 'vi', 'th', 'ja', 'zh-hans', 'zh-hant'];
const IN_FOLDER = new RegExp(`^/(?:${LANGUAGE_FOLDERS.join('|')})(?=/|$)`);

// --- Pages kept ahead -----------------------------------------------------
//
// A page is written only once every file it needs is on the device: what its
// own HTML names, and what those files load later (the scramble worker, the
// 3D cube), which the build lists (src/lib/offline-files.ts). Files are named
// by their content, so a page kept from an earlier deploy goes on with that
// deploy's files, and only the changed ones are fetched for a newer one.
//
// On Vercel every such URL ends in ?dpl=<deployment>. The files are kept and
// looked for by name alone, and fetched by the URL the page uses, which the
// browser may have already.
//
// The words of the page's language, and of the reader's, are files of it too.

const PAGES_CACHE = 'cfop-offline-pages-v1';
const FILES_LIST = '/_next/static/offline-files.json';
/** A kept page is fetched again for a newer build after this long, not at each deploy. */
const KEEP_MS = 24 * 60 * 60 * 1000;
/** What a file's answer says it is, by its name's ending. */
const TYPES = { js: 'javascript', css: 'css', woff2: 'font', json: 'json' };
/** The page being gathered: its HTML, and its files not looked at yet. */
let draft = null;
let filesList = null;
let fetching = null;

/** The files an HTML names, without queries: scripts, styles, fonts. Not the ones for browsers without modules. */
function filesOf(html) {
  // The router's data comes in pieces that can part a name.
  const text = html.replaceAll('"])</script><script>self.__next_f.push([1,"', '').replace(/<script[^>]*\bnomodule\b[^>]*>/gi, '');
  return [...new Set([...text.matchAll(/\/_next\/static\/[\w.~/-]+\.(?:js|css|woff2)\b/g)].map(([name]) => name))];
}

/** The files with each language's words, as an HTML's head script names them (src/i18n/word-files.ts). */
function wordsOf(html) {
  const files = /\["__words"\] = \{ files: (\{.*?\}\}), /.exec(html)?.[1];
  return files ? Object.fromEntries(Object.entries(JSON.parse(files)).map(([language, { words }]) => [language, `/_next/static/media/${words}.json`])) : {};
}
/** The language a page is written in: its folder's, else English. */
const languageOf = (page) => (IN_FOLDER.exec(page)?.[0].slice(1) ?? 'en');
/** The words a page needs: its own language's, and the reader's. */
function wordsFor(html, page, reader) {
  const words = Object.entries(wordsOf(html));
  return words.filter(([language]) => language.toLowerCase() === languageOf(page) || language === reader).map(([, name]) => name);
}

/** What an HTML's files' URLs end in: the deployment, on Vercel. */
const queryOf = (html) => /\/_next\/static\/[\w.~/-]+\.js(\?dpl=[\w-]+)/.exec(html)?.[1] ?? '';

/**
 * What a cache has for a request, to answer it with. Never by `match`: for the
 * URL being answered Chromium reads that body through this worker, and drops
 * it unfinished when the worker's memory is tidied up meanwhile. The page then
 * lost scripts that were here (net::ERR_ABORTED), and offline it has no other
 * way to them. What `matchAll` finds the browser reads by itself.
 */
const inCache = async (name, request, options) => (await (await caches.open(name)).matchAll(request, options))[0];

/** A file of a build's by its name, whichever deployment it came with. */
const fileHere = async (name) => await inCache(PAGES_CACHE, name) ?? inCache(CACHE_NAME, name, { ignoreSearch: true });
const allHere = async (names) => {
  const held = new Set((await Promise.all([PAGES_CACHE, CACHE_NAME].map(async (name) => (await caches.open(name)).keys()))).flat().map(({ url }) => new URL(url).pathname));
  return names.every((name) => held.has(name));
};

/**
 * How a request was answered: from the browser's own cache, which says nothing
 * of the line, and its bytes as sent. By the browser's word, not by the time:
 * Safari's cache took 5 to 74 ms on a busy machine. (Safari gives such an
 * answer 0 or 300 bytes sent and a body of 0.) Safari before 16.4 has no such
 * word: by the time, and packed four to one.
 */
function howAnswered(name, wait, bytes) {
  const entry = performance.getEntriesByName(new URL(name, self.location.href).href).at(-1);
  if (entry?.transferSize === undefined) return { cached: wait < 5, sent: bytes / 4 };
  return { cached: entry.transferSize === 0 || entry.encodedBodySize === 0, sent: entry.encodedBodySize };
}

/** Fetches one file for keeping, behind everything the page itself asks for; null when it is not to be had. */
async function fetchKept(name, type) {
  fetching = new AbortController();
  performance.clearResourceTimings(); // Room for this request's: the list ends at 250.
  const from = performance.now();
  try {
    const response = await fetch(name, { priority: 'low', signal: fetching.signal, credentials: 'same-origin' });
    if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes(type)) return null;
    const answered = performance.now();
    const body = await response.arrayBuffer();
    const told = { wait: answered - from, ms: performance.now() - answered, ...howAnswered(name, answered - from, body.byteLength) };
    return { type: response.headers.get('content-type'), body, told };
  } finally {
    fetching = null;
  }
}

/**
 * Goes on keeping `pages` (addresses) for the build `build` by one request at
 * most. Answers 'more', 'done', or 'stop' when it cannot go on now, and what
 * the request brought, after which wait, in which time and from where. `fonts` are the ones the page shown uses
 * beyond its HTML's (Vietnamese letters have a file of their own), `reader`
 * the language it is shown in. After the pages come the other languages'
 * words, so a language can be chosen offline too.
 */
async function keepNext({ pages, build, fonts, reader }) {
  const kept = await caches.open(PAGES_CACHE);
  for (const page of pages) {
    const before = await kept.match(page);
    if (before && await allHere(JSON.parse(before.headers.get('x-files'))) && (before.headers.get('x-build') === build || Date.now() - Number(before.headers.get('x-at')) < KEEP_MS)) continue;
    if (!filesList) {
      const list = await fetchKept(`${FILES_LIST}?${encodeURIComponent(build)}`, 'json');
      if (!list) return { next: 'stop' };
      filesList = JSON.parse(new TextDecoder().decode(list.body));
      return { next: 'more', ...list.told };
    }
    if (draft?.page !== page) {
      const html = await fetchKept(page, 'text/html');
      if (!html) return { next: 'stop' };
      const text = new TextDecoder().decode(html.body);
      const named = filesOf(text);
      // Another deploy came between the list and the page: from the start, next time.
      if (named.some((name) => /\.(?:js|css)$/.test(name) && !filesList.all.includes(name))) {
        filesList = null;
        return { next: 'stop' };
      }
      const files = [...new Set(named.flatMap((name) => [name, ...(filesList.later[name] ?? [])]).concat(fonts, wordsFor(text, page, reader)))];
      draft = { page, text, files, query: queryOf(text), left: [...files] };
      return { next: 'more', ...html.told };
    }
    while (draft.left.length > 0) {
      const name = draft.left[0];
      if (!await fileHere(name)) {
        const file = await fetchKept(`${name}${draft.query}`, TYPES[/\w+$/.exec(name)[0]]);
        if (!file) {
          draft = null;
          filesList = null;
          return { next: 'stop' };
        }
        await kept.put(name, new Response(file.body, { headers: { 'content-type': file.type } }));
        draft.left.shift();
        return { next: 'more', ...file.told };
      }
      draft.left.shift();
    }
    await kept.put(page, new Response(draft.text, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-build': build, 'x-at': String(Date.now()), 'x-files': JSON.stringify(draft.files), 'x-words': JSON.stringify(Object.values(wordsOf(draft.text))) } }));
    draft = null;
  }
  // An earlier build's page has the words that came with it; what is missing there may be gone.
  const page = await kept.match(pages[0]);
  if (page.headers.get('x-build') === build) {
    for (const name of JSON.parse(page.headers.get('x-words') ?? '[]')) {
      if (await fileHere(name)) continue;
      const file = await fetchKept(`${name}${queryOf(await page.text())}`, TYPES.json);
      if (!file) return { next: 'stop' };
      await kept.put(name, new Response(file.body, { headers: { 'content-type': file.type } }));
      return { next: 'more', ...file.told };
    }
  }
  await dropUnused(kept, pages);
  return { next: 'done' };
}

/** Another language's pages, and an earlier build's files no kept page has any more. */
async function dropUnused(kept, pages) {
  const used = new Set(pages);
  for (const page of pages) {
    const headers = (await kept.match(page))?.headers;
    for (const files of ['x-files', 'x-words']) for (const name of JSON.parse(headers?.get(files) ?? '[]')) used.add(name);
  }
  for (const request of await kept.keys()) {
    const { pathname } = new URL(request.url);
    if (!used.has(pathname)) await kept.delete(request);
  }
}

let keeping = Promise.resolve();
self.addEventListener('message', (event) => {
  if (event.data?.type === 'hold-pages') fetching?.abort();
  if (event.data?.type === 'take-over') event.waitUntil(self.skipWaiting());
  if (event.data?.type !== 'keep-pages') return;
  // One at a time, also with several tabs.
  keeping = keeping.then(() => keepNext(event.data)).catch(() => ({ next: 'held' }));
  event.waitUntil(keeping.then((answer) => event.ports[0]?.postMessage(answer)));
});

// --- Answers without a connection -----------------------------------------

/** A page at an address as it was last loaded, if all its files are here, or as it was kept ahead: the later one. */
async function pageHere(address) {
  const kept = await inCache(PAGES_CACHE, address);
  const loaded = await inCache(CACHE_NAME, address);
  const whole = async (page, names) => (page?.ok && await allHere(await names(page)) ? page : undefined);
  const asKept = () => whole(kept, (page) => JSON.parse(page.headers.get('x-files')));
  const asLoaded = () => whole(loaded, async (page) => {
    const text = await page.clone().text();
    return [...filesOf(text), ...wordsFor(text, address)];
  });
  const loadedLater = loaded && kept && Date.parse(loaded.headers.get('date')) >= Number(kept.headers.get('x-at'));
  return loadedLater ? await asLoaded() ?? asKept() : await asKept() ?? asLoaded();
}

/** What a page opened offline gets; undefined with nothing here. */
async function offlinePage(req, url) {
  const address = `${url.pathname}${url.search}`;
  const here = await pageHere(address);
  if (here) return here;
  const page = url.pathname.replace(IN_FOLDER, '') || '/';
  const copies = (path, search) => ['', ...LANGUAGE_FOLDERS.map((name) => `/${name}`)].map((folder) => `${folder}${path === '/' && folder ? '' : path}${search}`);
  for (const copy of copies(page, url.search)) if (copy !== address && await pageHere(copy)) return Response.redirect(copy);
  // Loaded, but some of its files did not come.
  const loaded = await inCache(CACHE_NAME, req);
  if (loaded) return loaded;
  if (url.pathname !== '/') for (const top of copies('/', '')) if (top !== address && await pageHere(top)) return Response.redirect(top);
  const top = await inCache(CACHE_NAME, '/');
  return top && url.pathname !== '/' ? Response.redirect('/') : top;
}

/** Back from Google's sign-in without a connection: the top page, which says that it failed (src/lib/google-return.ts). A hash of its own keeps the answer's out of the address. */
async function offlineSignIn() {
  for (const top of ['/', ...LANGUAGE_FOLDERS.map((name) => `/${name}`)]) if (await pageHere(top)) return Response.redirect(`${top}#sign-in-offline`);
  return Response.error();
}

/**
 * A worker's loader. The worker reads its files' names after the '#' of the
 * URL it was answered from, and a cached answer has the one of the page that
 * loaded it: without a URL of its own, the page's asking is taken.
 */
async function offlineWorker(req) {
  const kept = await fileHere(new URL(req.url).pathname);
  return kept && new Response(await kept.arrayBuffer(), { headers: { 'content-type': kept.headers.get('content-type') ?? 'text/javascript' } });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      // Safari cuts off every answer the worker in charge is still giving when
      // another takes its place: on the first load after a release a page lost
      // its scripts, the 3D cube's among them. So a new worker waits for the
      // page's word that nothing is on its way (lib/offline-pages.ts), or for
      // the last tab to close.
      .then(() => (self.registration.active ? undefined : self.skipWaiting())),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME && k !== PAGES_CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** A file kept ahead, or that came with another deployment (the logo has ?dpl= too). */
async function offlineFile(req) {
  const { pathname, search } = new URL(req.url);
  return search === '' || search.startsWith('?dpl=') ? fileHere(pathname) : undefined;
}

function staleWhileRevalidate(event) {
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const [cached] = await cache.matchAll(event.request); // As inCache does.
      const fetchPromise = fetch(event.request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(async () => cached ?? await offlineFile(event.request) ?? Response.error());
      return cached || fetchPromise;
    })(),
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Its request is never kept: the address has an ID token after the '#'.
  if (url.pathname === '/auth/google' && req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(offlineSignIn));
    return;
  }
  if (url.pathname === '/account' || url.pathname.startsWith('/auth/') || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_vercel/')) return;
  if (url.searchParams.has('_rsc') || req.headers.get('RSC') === '1') return;
  // The app's own scripts are all under /_next/; any other script is Vercel's.
  if (req.destination === 'script' && !url.pathname.startsWith('/_next/')) return;

  // Navigation requests (HTML): network-first so deploys propagate quickly,
  // fall back to cache when offline. Workers likewise (see above).
  if (req.mode === 'navigate' || req.destination === 'worker') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, fresh.clone());
          return fresh;
        } catch {
          const kept = req.mode === 'navigate' ? await offlinePage(req, url) : await offlineWorker(req);
          return kept || Response.error();
        }
      })(),
    );
    return;
  }

  // Everything else (JS/CSS/SVG/PNG/font): stale-while-revalidate.
  staleWhileRevalidate(event);
});
