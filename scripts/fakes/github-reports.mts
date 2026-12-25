// A stand-in for the parts of GitHub's REST API the reports route uses
// (lib/reports/reports-handler.ts): the default branch's tree and a file's
// raw contents, over files kept in memory. Used by
// scripts/verify-reports.mts and scripts/fake-reports-server.mts; never the
// real repository.

export interface FakeGitHub {
  files: Map<string, string | Uint8Array>;
  /** Requests as "<method> <path>", the API's base and repository left out. */
  log: string[];
  /** Answer every request with this status instead (an outage). */
  failWith: number | null;
  /** The token every request must carry. */
  token: string;
  handle(request: Request): Promise<Response>;
}

export function fakeGitHub(repository: string, token: string, files: Record<string, string | Uint8Array> = {}): FakeGitHub {
  const fake: FakeGitHub = {
    files: new Map(Object.entries(files)),
    log: [],
    failWith: null,
    token,
    async handle(request) {
      const url = new URL(request.url);
      const prefix = `/repos/${repository}`;
      const path = url.pathname.replace(/^\/api\/v3/, '');
      fake.log.push(`${request.method} ${path.replace(prefix, '')}${url.search}`);
      if (request.headers.get('Authorization') !== `Bearer ${fake.token}`) return Response.json({ message: 'Bad credentials' }, { status: 401 });
      if (fake.failWith) return Response.json({ message: 'failed' }, { status: fake.failWith });
      if (!path.startsWith(`${prefix}/`)) return Response.json({ message: 'Not Found' }, { status: 404 });
      const rest = path.slice(prefix.length);
      if (request.method === 'GET' && rest === '/git/trees/HEAD') {
        const tree = [...fake.files.keys()].sort().map((file) => ({ path: file, type: 'blob' }));
        return Response.json({ sha: 'tree', tree, truncated: false });
      }
      if (rest.startsWith('/contents/')) {
        const file = rest.slice('/contents/'.length).split('/').map(decodeURIComponent).join('/');
        if (request.method === 'GET') {
          if (!request.headers.get('Accept')?.includes('raw')) return Response.json({ message: 'raw only here' }, { status: 400 });
          const content = fake.files.get(file);
          return content === undefined ? Response.json({ message: 'Not Found' }, { status: 404 }) : new Response(content as BodyInit);
        }
      }
      return Response.json({ message: 'Not Found' }, { status: 404 });
    },
  };
  return fake;
}

/** A grey 320×200 PNG, a release's screenshot. */
export const SAMPLE_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAUAAAADICAIAAAAWZq/8AAABvUlEQVR42u3TMQkAAAzEwPev74fKqYhOhYNTEEjaAZ6KBGBgwMCAgcHAgIEBAwMGBgMDBgYMDAYGDAwYGDAwGBgwMGBgwMBgYMDAgIHBwICBAQMDBgYDAwYGDAwYGAwMGBgwMBgYMDBgYMDAYGDAwICBwcAqgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGAwMGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGAwMGBgwMGBgMDBgYMDAgIHBwICBAQODgQEDAwYGDAwGBgwMGBgwMBgYMDBgYDAwYGDAwICBwcCAgQEDg4FVAAMDBgYMDAYGDAwYGDAwGBgwMGBgMDBgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYMDAYGDAwICBwcCAgQEDAwYGAwMGBgwMBgYMDBgYMDAYGDAwYGDAwGBgwMDAxQJjfySg6GNYNwAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/** Fourteen days up to the 14th, the 10th left out (a day without data). */
const days = (values: number[]) => values.map((value, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, value }))
  .filter((point) => point.date !== '2026-12-10');

const ATTEMPT_KINDS = [
  { platform: 'web', os: 'macOS', browser: 'Chrome', brand: 'gan', model: 'GANi4', steps: ['dialog', 'chooser', 'picked', 'connected', 'solved'], result: 'connected' },
  { platform: 'web', os: 'Windows', browser: 'Edge', brand: 'gan', model: '', steps: ['dialog', 'model', 'chooser', 'picked', 'mac'], result: 'failed', stage: 'decrypt_failed' },
  { platform: 'web', os: 'Android', browser: 'Chrome', brand: 'moyu', model: 'WCU_MY32', steps: ['dialog', 'model', 'chooser', 'picked', 'connected', 'verified'], result: 'connected' },
  { platform: 'ios', os: 'iOS', browser: '', brand: 'qiyi', model: '', steps: [], result: 'failed', stage: 'not_found' },
  { platform: 'web', os: 'macOS', browser: 'Chrome', brand: '', model: '', steps: ['dialog', 'model', 'chooser'], result: 'left', stage: 'chooser' },
  { platform: 'web', os: 'Windows', browser: 'Chrome', brand: 'giiker', model: 'Gi', steps: ['dialog', 'chooser', 'bogus', 'picked'], result: 'failed', stage: 'timeout' },
];

/** A day's smart cube section: four tiles, the connecting funnel, two breakdowns and fourteen attempts (one written wrong). */
export const SAMPLE_SMART_CUBE = {
  tiles: [
    { label: 'Solved or practised with a cube (7 days)', value: 38, unit: 'people', prev: 35, avg: 33.1, series: days([24, 25, 27, 26, 28, 30, 29, 31, 33, 0, 34, 35, 35, 38]) },
    { label: 'Connected', value: 17, unit: 'people', prev: 14, avg: 13.4, series: days([10, 12, 11, 13, 12, 14, 13, 15, 14, 0, 13, 15, 14, 17]) },
    { label: 'Connection success', value: 62, unit: '%', prev: 58, avg: 57.5, series: days([50, 52, 55, 51, 54, 56, 58, 57, 59, 0, 60, 58, 58, 62]) },
    { label: 'Opened the dialog', value: 41, unit: 'people', prev: 44, avg: 39.2, series: days([30, 33, 35, 34, 38, 36, 40, 39, 42, 0, 41, 43, 44, 41]) },
  ],
  funnel: [
    { label: 'Opened the dialog', value: 41, unit: 'people' }, { label: 'Picked a brand', value: 30 }, { label: 'Picked a device', value: 26 },
    { label: 'MAC step', value: 12 }, { label: 'Connected', value: 17 }, { label: 'Checked', value: 9 }, { label: 'Solved or practised', value: 14 },
  ],
  breakdowns: [
    { title: 'Brand', rows: [{ label: 'GAN', value: 21 }, { label: 'MoYu', value: 9 }, { label: 'QiYi', value: 6 }, { label: 'Giiker', value: 2 }] },
    { title: 'Stage failed', unit: 'attempts', rows: [{ label: 'mac_needed', value: 7 }, { label: 'decrypt_failed', value: 4 }, { label: 'timeout', value: 2 }] },
  ],
  attempts: [
    ...Array.from({ length: 13 }, (_, i) => ({ time: `2026-12-14T${String(8 + i).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}:00+09:00`, ...ATTEMPT_KINDS[i % ATTEMPT_KINDS.length] })),
    { time: 'yesterday', result: 'connected' },
  ],
  attempts_total: 52,
  notes: ['An attempt is a page load\'s attempt number with its session.'],
};

/** A day's target search words, made up: some shown, one only the week before, one group not shown, and entries written wrong. */
export const SAMPLE_SEARCH_TARGETS = {
  from: '2026-12-08', to: '2026-12-14', note: 'Counted by Search Console, three days late.',
  groups: [
    { lang: 'en', label: 'English', terms: [
      { term: 'sample cube words', impressions: 0, clicks: 0, position: null, prev: 6 },
      { term: 'sample timer', impressions: 240, clicks: 12, position: 7.4, prev: 180 },
      { term: 'sample trainer with a name long enough to take a second line on a phone', impressions: 31, clicks: 0, position: 24.6, prev: 0 },
    ] },
    { lang: 'vi', label: 'Vietnamese', terms: [{ term: 'từ khóa mẫu', impressions: 0, clicks: 0, position: null, prev: 0 }, { term: 'công thức ví dụ', impressions: 0, clicks: 0, position: null, prev: 0 }] },
    { lang: 'zh-Hans', label: 'Chinese', terms: [{ term: '示例词语', impressions: 3, clicks: 0, position: 58 }, { term: 7, impressions: 1 }, { term: 'no count' }] },
    { lang: '"><b>', label: 'A wrong language', terms: [{ term: 'kept without lang', impressions: 0, position: 4 }] },
    { lang: 'fr', label: 'Nothing in it', terms: [] },
  ],
};

/**
 * Two days of reports (an older one as HTML, the latest as data, version 2)
 * and three releases: a larger one with its effect, a small one with a
 * screenshot, and an older page as HTML.
 */
export const SAMPLE_REPORTS: Record<string, string | Uint8Array> = {
  'README.md': '# Reports\n',
  'reports/2026-12-13.json': JSON.stringify({
    date: '2026-12-13', generated_at: '2026-12-13T21:00:00Z', summary: 'Random practice drew most new visitors; sign-ups flat.',
    proposals: [{ id: '2026-12-13-p1', title: 'Show the F2L list before the PLL list on the top page' }],
  }),
  'reports/2026-12-13.html': '<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.6 system-ui,sans-serif;margin:24px;color:#222;background:var(--background,#fff)}h1{font-size:20px}</style></head><body><h1>Report for 2026-12-13</h1><p>Random practice drew most new visitors.</p><ul><li>Visitors: 412</li><li>Sign-ups: 9</li></ul></body></html>',
  'reports/2026-12-14.json': JSON.stringify({
    version: 2, date: '2026-12-14', generated_at: '2026-12-14T21:00:00Z', summary: 'Full Solve sessions grew 18 %; the Stats page is opened from records more than from the top page.',
    tiles: [
      { label: 'Visitors', value: 412, unit: 'visitors', chart: true, prev: 380, avg: 365.4, series: days([300, 320, 310, 330, 350, 340, 360, 345, 370, 0, 390, 395, 380, 412]) },
      { label: 'From search', value: 120, unit: 'visits', chart: true, prev: 101, avg: 98.2, series: days([80, 85, 90, 88, 95, 92, 99, 97, 100, 0, 104, 98, 101, 120]) },
      { label: 'Timed or practised', value: 31, unit: '%', prev: 29, avg: 28.7, series: days([27, 28, 26, 29, 30, 28, 27, 29, 28, 0, 30, 28, 29, 31]) },
      { label: 'Sign-ups', value: 9, unit: 'people', prev: 7, avg: 6.1, series: days([5, 6, 4, 7, 6, 5, 8, 6, 7, 0, 5, 6, 7, 9]) },
    ],
    metrics: [
      { label: 'Sessions', level: 0, value: 520, prev: 488, avg: 470.2, unit: 'visits', series: days([400, 420, 415, 430, 450, 440, 460, 455, 470, 0, 480, 470, 488, 520]) },
      { label: 'From search', level: 1, value: 120, prev: 101, avg: 98.2, unit: '', series: days([80, 85, 90, 88, 95, 92, 99, 97, 100, 0, 104, 98, 101, 120]) },
      { label: 'Direct', level: 1, value: 300, prev: 290, avg: 280, unit: '' },
      { label: 'Full Solves', level: 0, value: 1204, prev: 1020, avg: 990.5, unit: 'solves', chart: true, series: days([900, 950, 920, 980, 1000, 990, 1010, 1005, 1020, 0, 1030, 1000, 1020, 1204]) },
      { label: 'Errors', level: 0, value: 12, prev: 20, avg: 18, unit: 'errors', better: 'down' },
      { label: 'Mobile share', level: 0, value: 27, prev: 19, avg: 25, unit: '%' },
    ],
    funnel: [{ label: 'Visitors', value: 412, unit: 'visitors' }, { label: 'Opened a case', value: 280 }, { label: 'Timed or practised', value: 128 }],
    breakdowns: [
      { title: 'Browser language', rows: [{ label: 'English', value: 300 }, { label: 'Japanese', value: 60 }, { label: 'Other', value: 52 }] },
      { title: 'Country', unit: 'visits', rows: [{ label: 'United States', value: 150 }, { label: 'Japan', value: 70 }], note: 'Counted by Vercel, apart from the visitors above.' },
    ],
    insights: [{ title: 'Full Solve sessions grew 18 %', body: 'Most of the growth came from returning visitors.' }],
    effects: [
      { slug: 'stats-page', title: 'Stats page', released: '2026-12-08', metric: 'Returning visitors', before: '31 %', after: '34 %', verdict: 'measuring', comment: 'Two weeks of data so far.' },
      { slug: 'not-there', title: 'Without a page', released: '2026-12-12', metric: 'Errors', before: '3', after: '0', verdict: 'effective', comment: '' },
      { title: 'A new measure', released: '2026-12-13', metric: 'Has a value', before: '—', after: '59 visitors', verdict: 'working', comment: '' },
    ],
    proposals: [
      { id: '2026-12-14-p1', title: 'Link the Stats page from the top page', why: 'It is opened from records more than from the top page.', what: 'Add a row under the Full Solve panel.' },
      { id: '2026-12-14-p2', title: 'Ask for a smart cube after the third Full Solve', why: 'Few visitors find the smart cube settings.', what: 'Show one line after the third solve.', note: 'Waits for the 1.0 review.' },
    ],
    notes: ['Days run 0:00 to 24:00 JST.', 'The 7-day average leaves out the 10th.'],
    search_targets: SAMPLE_SEARCH_TARGETS,
    smart_cube: SAMPLE_SMART_CUBE,
  }),
  'releases/stats-page.json': JSON.stringify({
    version: 2, slug: 'stats-page', title: 'Stats page', released: '2026-12-08', size: 'large', summary: 'Two weeks of data so far; returning visitors open it twice a week.',
    sections: [{ heading: 'What changed', body: 'A page of its own for the figures.\n\nIt opens from the records and the top page.' }],
    images: [{ path: 'releases/stats-page/stats.png', caption: 'The Stats page on a phone', alt: 'Stats page' }, { path: 'releases/other/x.png', caption: 'Not its own folder' }],
    commits: ['5c44f3a', 'not-a-sha'], links: [{ label: 'Stats', path: '/stats' }, { label: 'Elsewhere', path: '//example.com' }],
    effect: {
      status: 'measuring', closed: false, aim: 'More returning visitors.', metric: 'Returning visitors (%)', unit: '%',
      series: [{ date: '2026-12-01', value: 30 }, { date: '2026-12-05', value: 31 }, { date: '2026-12-09', value: 33 }, { date: '2026-12-14', value: 34 }],
      baseline: { label: '14 days before', value: 31 }, before: '31 %', after: '34 %', verdict_comment: 'Rising, too early to say.', next_step: 'Measure until the 22nd.',
      log: [{ date: '2026-12-08', text: 'Released.' }],
    },
  }),
  'releases/stats-page/stats.png': SAMPLE_PNG,
  'releases/pb-chip.json': JSON.stringify({
    version: 2, slug: 'pb-chip', title: 'PB chip on results', released: '2026-12-11', size: 'small', summary: 'A green chip under a time that beats the best.',
    sections: [{ body: 'Shown on a result, not on a record’s page.' }], images: [{ path: 'releases/pb-chip/chip.png', caption: 'The chip under a time', alt: 'PB chip' }],
  }),
  'releases/pb-chip/chip.png': SAMPLE_PNG,
  'releases/pb-chip/notes.txt': 'not an image',
  'releases/old-page.json': JSON.stringify({ slug: 'old-page', title: 'An older page', released: '2026-12-01', summary: 'Kept as HTML.' }),
  'releases/old-page.html': '<!doctype html><html><head><meta charset="utf-8"></head><body><h1>An older page</h1></body></html>',
};
