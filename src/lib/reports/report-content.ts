// A report's and a release page's content as data (version 2, docs/reports.md):
// Cube Coach writes it as JSON and the app draws it with its own panels, in
// its theme and at the reader's width. A file without `version: 2` is shown
// as its HTML instead. Everything read here is checked and cut to size: the
// repository is ours, but the screen must not break on a file written wrong.

/** A release's effect as measured so far. */
export const EFFECT_STATUSES = ['measuring', 'effective', 'no_change', 'inconclusive'] as const;
export type EffectStatus = (typeof EFFECT_STATUSES)[number];
/** A day's verdict on a release: an effect's status, or `working` for something that only has to run (a new measure). */
export const VERDICTS = [...EFFECT_STATUSES, 'working'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** A figure day by day: the latest 14 days, days without data left out. */
export type Series = { date: string; value: number }[];

export interface ReportTile {
  label: string;
  series: Series;
  value: number | null;
  unit: string;
  prev: number | null;
  avg: number | null;
}

export interface ReportMetric {
  label: string;
  /** 0 a figure, 1 a part of the one above it (indented). */
  level: 0 | 1;
  value: number | null;
  prev: number | null;
  avg: number | null;
  unit: string;
  series: Series;
}

export interface ReportBreakdown {
  title: string;
  rows: { label: string; value: number }[];
  note: string;
}

export interface ReportInsight {
  title: string;
  body: string;
}

export interface ReportEffect {
  /** A release page's slug, or '' when it has none. */
  slug: string;
  title: string;
  released: string;
  metric: string;
  before: string;
  after: string;
  verdict: Verdict;
  comment: string;
}

export interface ReportContent {
  tiles: ReportTile[];
  metrics: ReportMetric[];
  /** The visitors' path, widest first (visitors, those who opened a case, those who timed or practised). */
  funnel: { label: string; value: number }[];
  breakdowns: ReportBreakdown[];
  insights: ReportInsight[];
  effects: ReportEffect[];
  notes: string[];
}

/** A proposal's own text in a version 2 report (its id and title are read for every report). */
export interface ProposalText {
  why: string;
  what: string;
  note: string;
}

/** A larger release's effect, measured: what it aims at, the figure watched day by day, and the verdict. */
export interface ReleaseEffect {
  status: EffectStatus;
  closed: boolean;
  aim: string;
  metric: string;
  unit: string;
  series: Series;
  baseline: { label: string; value: number } | null;
  before: string;
  after: string;
  verdict_comment: string;
  next_step: string;
  log: { date: string; text: string }[];
}

export interface ReleaseImage {
  /** releases/<slug>/<name>.png (or .jpg, .webp), read through /api/reports?image=. */
  path: string;
  caption: string;
  alt: string;
}

/** A release page as data: what changed, in sections, with screenshots, commits, links and (for a larger one) its effect. */
export interface ReleaseContent {
  sections: { heading: string; body: string }[];
  images: ReleaseImage[];
  commits: string[];
  /** Paths within cfop.app. */
  links: { label: string; path: string }[];
  effect: ReleaseEffect | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Raw = Record<string, unknown> | null | undefined;

export const text = (value: unknown, max = 2000) => (typeof value === 'string' ? value.slice(0, max) : '');
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const date = (value: unknown) => (typeof value === 'string' && DATE.test(value) ? value : '');
const list = (value: unknown, max: number): Raw[] => (Array.isArray(value) ? value.slice(0, max).filter((item) => item && typeof item === 'object') : []);

function readSeries(value: unknown, max = 60): Series {
  return list(value, 400).flatMap((point) => {
    const day = date(point?.date);
    const figure = number(point?.value);
    return day && figure !== null ? [{ date: day, value: figure }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(-max);
}

/** Whether a report's or a release's JSON is drawn from its data (version 2). */
export const isVersion2 = (parsed: Raw) => parsed?.version === 2;

export function readReportContent(parsed: Raw): ReportContent {
  return {
    tiles: list(parsed?.tiles, 8).map((tile) => ({
      label: text(tile?.label, 80), value: number(tile?.value), unit: text(tile?.unit, 12), prev: number(tile?.prev), avg: number(tile?.avg),
      series: readSeries(tile?.series),
    })),
    metrics: list(parsed?.metrics, 80).map((metric) => ({
      label: text(metric?.label, 120), level: metric?.level === 1 ? 1 : 0,
      value: number(metric?.value), prev: number(metric?.prev), avg: number(metric?.avg), unit: text(metric?.unit, 12),
      series: readSeries(metric?.series),
    })),
    funnel: list(parsed?.funnel, 8).flatMap((step) => {
      const value = number(step?.value);
      return value === null ? [] : [{ label: text(step?.label, 80), value }];
    }),
    breakdowns: list(parsed?.breakdowns, 12).map((breakdown) => ({
      title: text(breakdown?.title, 120),
      rows: list(breakdown?.rows, 30).flatMap((row) => {
        const value = number(row?.value);
        return value === null ? [] : [{ label: text(row?.label, 80), value }];
      }),
      note: text(breakdown?.note, 600),
    })),
    insights: list(parsed?.insights, 20).map((insight) => ({ title: text(insight?.title, 200), body: text(insight?.body, 1500) })),
    effects: list(parsed?.effects, 30).map((effect) => ({
      slug: typeof effect?.slug === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(effect.slug) ? effect.slug : '',
      title: text(effect?.title, 200), released: text(effect?.released, 40), metric: text(effect?.metric, 300),
      before: text(effect?.before, 600), after: text(effect?.after, 600),
      verdict: VERDICTS.find((value) => value === effect?.verdict) ?? 'measuring', comment: text(effect?.comment, 1500),
    })),
    notes: (Array.isArray(parsed?.notes) ? parsed.notes : []).slice(0, 20).flatMap((note) => (typeof note === 'string' && note ? [note.slice(0, 1500)] : [])),
  };
}

export function readProposalText(proposal: Raw): ProposalText {
  return { why: text(proposal?.why, 1500), what: text(proposal?.what, 1500), note: text(proposal?.note, 1000) };
}

/** An image a release may show: under its own folder, png, jpg or webp. */
export const RELEASE_IMAGE = /^releases\/[a-z0-9][a-z0-9_-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(png|jpe?g|webp)$/;
export const releaseImagePath = (slug: string, path: unknown) => typeof path === 'string'
  && path.startsWith(`releases/${slug}/`) && RELEASE_IMAGE.test(path);

export function readReleaseEffect(effect: Raw): ReleaseEffect {
  const baseline = effect?.baseline && typeof effect.baseline === 'object' ? effect.baseline as Raw : null;
  const baselineValue = number(baseline?.value);
  return {
    status: EFFECT_STATUSES.find((value) => value === effect?.status) ?? 'measuring',
    closed: effect?.closed === true,
    aim: text(effect?.aim, 1500), metric: text(effect?.metric, 600), unit: text(effect?.unit, 12),
    series: readSeries(effect?.series, 400),
    baseline: baselineValue === null ? null : { label: text(baseline?.label, 120), value: baselineValue },
    before: text(effect?.before, 1000), after: text(effect?.after, 1000),
    verdict_comment: text(effect?.verdict_comment, 2000), next_step: text(effect?.next_step, 1000),
    log: list(effect?.log, 100).flatMap((entry) => {
      const body = text(entry?.text, 1500);
      return body ? [{ date: date(entry?.date), text: body }] : [];
    }),
  };
}

export function readReleaseContent(parsed: Raw, slug: string): ReleaseContent {
  const effect = parsed?.effect && typeof parsed.effect === 'object' ? parsed.effect as Raw : null;
  return {
    sections: list(parsed?.sections, 30).flatMap((section) => {
      const body = text(section?.body, 6000);
      const heading = text(section?.heading, 200);
      return body || heading ? [{ heading, body }] : [];
    }),
    images: list(parsed?.images, 20).flatMap((image) => (releaseImagePath(slug, image?.path)
      ? [{ path: image!.path as string, caption: text(image?.caption, 300), alt: text(image?.alt, 300) }] : [])),
    commits: (Array.isArray(parsed?.commits) ? parsed.commits : []).filter((sha): sha is string => typeof sha === 'string' && /^[0-9a-f]{7,40}$/i.test(sha)).slice(0, 30),
    links: list(parsed?.links, 20).flatMap((link) => {
      const path = text(link?.path, 300);
      // Only a path within the app: one slash, not two (another host).
      return /^\/(?!\/)[^\s]*$/.test(path) ? [{ label: text(link?.label, 120) || path, path }] : [];
    }),
    effect: effect ? readReleaseEffect(effect) : null,
  };
}
