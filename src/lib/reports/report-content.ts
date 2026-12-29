// A report's and a release page's content as data (version 2, docs/reports.md):
// Cube Coach writes it as JSON and the app draws it with its own panels, in
// its theme and at the reader's width. A file without `version: 2` is shown
// as its HTML instead. Everything read here is checked and cut to size: the
// repository is ours, but the screen must not break on a file written wrong.

import type { AppPlatform } from '@/lib/native';

/** A release's effect as measured so far. */
export const EFFECT_STATUSES = ['measuring', 'effective', 'no_change', 'inconclusive'] as const;
export type EffectStatus = (typeof EFFECT_STATUSES)[number];
/** A day's verdict on a release: an effect's status, or `working` for something that only has to run (a new measure). */
export const VERDICTS = [...EFFECT_STATUSES, 'working'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** A figure day by day: the latest 14 days, days without data left out. */
export type Series = { date: string; value: number }[];

/** Which way a figure is better: up (visitors), down (errors), or neither. */
export type Better = 'up' | 'down' | 'none';

export interface ReportTile {
  label: string;
  series: Series;
  value: number | null;
  /** What it counts (人, 件, %), from the data or, for an older file, its label. */
  unit: string;
  better: Better;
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
  better: Better;
  series: Series;
}

export interface ReportBreakdown {
  title: string;
  rows: { label: string; value: number }[];
  unit: string;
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

/** The steps of connecting a smart cube, in order, as a report's attempt lists those it went through. */
export const CONNECT_STEPS = ['dialog', 'model', 'chooser', 'picked', 'mac', 'connected', 'verified', 'solved'] as const;
export type ConnectStep = (typeof CONNECT_STEPS)[number];
export const ATTEMPT_RESULTS = ['connected', 'failed', 'left'] as const;
export type AttemptResult = (typeof ATTEMPT_RESULTS)[number];

/** One attempt to connect a smart cube: when, on what, which cube, how far it went and how it ended. */
export interface SmartCubeAttempt {
  /** As written (ISO with the report's offset); the screen shows its hour and minute. */
  time: string;
  platform: AppPlatform | '';
  os: string;
  browser: string;
  /** A brand id (gan, moyu, ...) or ''. */
  brand: string;
  model: string;
  /** The steps it went through, in CONNECT_STEPS' order. */
  steps: ConnectStep[];
  result: AttemptResult;
  /** Where it stopped: a failure's stage (mac_needed, ...) or the step a left attempt reached. */
  stage: string;
}

/** A report's smart cube section (optional): its own tiles, the connecting funnel, breakdowns and the attempts. */
export interface SmartCubeReport {
  tiles: ReportTile[];
  funnel: { label: string; value: number; unit: string }[];
  breakdowns: ReportBreakdown[];
  attempts: SmartCubeAttempt[];
  /** How many attempts there were when the list was cut, else null. */
  attemptsTotal: number | null;
  notes: string[];
}

/** A target search word over the report's 7 days. */
export interface SearchTerm {
  term: string;
  impressions: number;
  clicks: number;
  /** The mean position in the results (1 is best), null when it was not shown. */
  position: number | null;
  /** The impressions of the 7 days before, null when not known. */
  prev: number | null;
}

/** A report's target search words (optional), a group per language. */
export interface SearchTargets {
  from: string;
  to: string;
  note: string;
  groups: {
    /** A language tag for the words' glyphs, or ''. */
    lang: string;
    label: string;
    terms: SearchTerm[];
  }[];
}

/** Attempts read from a report at most. */
export const ATTEMPTS_MAX = 200;

export interface ReportContent {
  tiles: ReportTile[];
  metrics: ReportMetric[];
  /** The visitors' path, widest first (visitors, those who opened a case, those who timed or practised). */
  funnel: { label: string; value: number; unit: string }[];
  breakdowns: ReportBreakdown[];
  insights: ReportInsight[];
  effects: ReportEffect[];
  notes: string[];
  /** The smart cube section, for a report that has one. */
  smartCube: SmartCubeReport | null;
  /** The target search words, for a report that has them. */
  searchTargets: SearchTargets | null;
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

/**
 * The units a label may end with in brackets ("訪問者 (人)"), as files from
 * before `unit` was on every figure wrote them. Anything else in brackets
 * ("(中央値)") is part of the name.
 */
const BRACKET_UNITS = new Set(['人', '回', '件', 'セッション', 'ページ', '日', '秒', '分', '時間', '個', '手', '%']);
/** A unit read from how a label ends, for a file without one: "開いた人" counts people, "開いた回数" times. */
const ENDING_UNITS: [RegExp, string][] = [[/回数?$/, '回'], [/ページ数$/, 'ページ'], [/ページビュー$/, '回'], [/(人|者)$/, '人'], [/件数?$/, '件']];
/** Figures that are better lower, for a file without `better`. */
const LOWER_IS_BETTER = /エラー|失敗|連打|離脱|直帰|error|fail|bounce/i;

/** A label without a unit in brackets at its end, and that unit. */
function splitUnit(label: string): { label: string; unit: string } {
  const match = /^(.*\S)\s*[(（]([^()（）]{1,8})[)）]$/.exec(label);
  if (match && BRACKET_UNITS.has(match[2].trim())) return { label: match[1], unit: match[2].trim() };
  return { label, unit: '' };
}

/** The unit a label's ending names ("練習した人"), past a qualifier in brackets ("(中央値)"). */
function endingUnit(label: string) {
  const name = label.replace(/\s*[(（][^()（）]*[)）]$/, '');
  return ENDING_UNITS.find(([ending]) => ending.test(name))?.[1] ?? '';
}

/** A figure's label and unit: the data's unit, else one its label names, else its parent's. */
function labelled(raw: Raw, max: number, parentUnit = '') {
  const given = text(raw?.unit, 12).trim();
  const split = splitUnit(text(raw?.label, max));
  return { label: split.label, unit: given || split.unit || endingUnit(split.label) || parentUnit };
}

/** The data's `better`, else down for a name like an error's, else the figure above's (a part), else up. */
function readBetter(raw: Raw, label: string, parent: Better = 'up'): Better {
  const given = raw?.better;
  if (given === 'up' || given === 'down' || given === 'none') return given;
  return LOWER_IS_BETTER.test(label) ? 'down' : parent;
}

function readTiles(value: unknown, max: number): ReportTile[] {
  return list(value, max).map((tile) => {
    const { label, unit } = labelled(tile, 80);
    return { label, unit, better: readBetter(tile, label), value: number(tile?.value), prev: number(tile?.prev), avg: number(tile?.avg), series: readSeries(tile?.series) };
  });
}

function readFunnel(value: unknown) {
  return list(value, 8).flatMap((step) => {
    const figure = number(step?.value);
    return figure === null ? [] : [{ ...labelled(step, 80), value: figure }];
  });
}

function readBreakdowns(value: unknown, fallbackUnit: string): ReportBreakdown[] {
  return list(value, 12).map((breakdown) => ({
    title: text(breakdown?.title, 120),
    rows: list(breakdown?.rows, 30).flatMap((row) => {
      const figure = number(row?.value);
      // Long enough for a search's words with the figures after them, which a cut would lose.
      return figure === null ? [] : [{ label: text(row?.label, 300), value: figure }];
    }),
    // A breakdown is of the visitors unless it says otherwise.
    unit: text(breakdown?.unit, 12).trim() || fallbackUnit,
    note: text(breakdown?.note, 600),
  }));
}

const readNotes = (value: unknown) => (Array.isArray(value) ? value : []).slice(0, 20).flatMap((note) => (typeof note === 'string' && note ? [note.slice(0, 1500)] : []));

function readAttempt(raw: Raw): SmartCubeAttempt[] {
  const time = text(raw?.time, 40);
  const result = ATTEMPT_RESULTS.find((value) => value === raw?.result);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time) || !result) return [];
  const given = Array.isArray(raw?.steps) ? raw.steps : [];
  return [{
    time,
    platform: (['web', 'ios', 'android'] as const).find((value) => value === raw?.platform) ?? '',
    os: text(raw?.os, 40), browser: text(raw?.browser, 40),
    brand: /^[a-z]{1,16}$/.test(text(raw?.brand, 16)) ? text(raw?.brand, 16) : '',
    model: text(raw?.model, 40),
    steps: CONNECT_STEPS.filter((step) => given.includes(step)),
    result,
    stage: /^[a-z0-9_]{1,32}$/.test(text(raw?.stage, 32)) ? text(raw?.stage, 32) : '',
  }];
}

/** The smart cube section: null without one, so a day from before it is drawn as it was. */
export function readSmartCube(value: unknown): SmartCubeReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Raw;
  const funnel = readFunnel(raw?.funnel);
  const attempts = list(raw?.attempts, ATTEMPTS_MAX).flatMap(readAttempt);
  const total = number(raw?.attempts_total);
  const section: SmartCubeReport = {
    tiles: readTiles(raw?.tiles, 4),
    funnel,
    breakdowns: readBreakdowns(raw?.breakdowns, funnel[0]?.unit ?? ''),
    attempts,
    attemptsTotal: total !== null && total > attempts.length ? Math.round(total) : null,
    notes: readNotes(raw?.notes),
  };
  return section.tiles.length + section.funnel.length + section.breakdowns.length + section.attempts.length > 0 ? section : null;
}

/** The target search words: null without any, so a day from before them is drawn as it was. */
export function readSearchTargets(value: unknown): SearchTargets | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Raw;
  const groups = list(raw?.groups, 20).map((group) => ({
    lang: typeof group?.lang === 'string' && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(group.lang) ? group.lang : '',
    label: text(group?.label, 80),
    terms: list(group?.terms, 50).flatMap((item): SearchTerm[] => {
      const term = text(item?.term, 300).trim();
      const impressions = number(item?.impressions);
      if (!term || impressions === null) return [];
      return [{ term, impressions, clicks: number(item?.clicks) ?? 0, position: impressions > 0 ? number(item?.position) : null, prev: number(item?.prev) }];
    }),
  })).filter((group) => group.terms.length > 0);
  return groups.length > 0 ? { from: date(raw?.from), to: date(raw?.to), note: text(raw?.note, 600), groups } : null;
}

export function readReportContent(parsed: Raw): ReportContent {
  const tiles = readTiles(parsed?.tiles, 8);
  let parent: { unit: string; better: Better } = { unit: '', better: 'up' };
  const metrics: ReportMetric[] = list(parsed?.metrics, 80).map((metric) => {
    const level = metric?.level === 1 ? 1 : 0;
    const { label, unit } = labelled(metric, 120, level === 1 ? parent.unit : '');
    const better = readBetter(metric, label, level === 1 ? parent.better : 'up');
    if (level === 0) parent = { unit, better };
    return {
      label, level, unit, better,
      value: number(metric?.value), prev: number(metric?.prev), avg: number(metric?.avg), series: readSeries(metric?.series),
    };
  });
  const funnel = readFunnel(parsed?.funnel);
  return {
    tiles,
    metrics,
    funnel,
    breakdowns: readBreakdowns(parsed?.breakdowns, funnel[0]?.unit ?? ''),
    insights: list(parsed?.insights, 20).map((insight) => ({ title: text(insight?.title, 200), body: text(insight?.body, 1500) })),
    effects: list(parsed?.effects, 30).map((effect) => ({
      slug: typeof effect?.slug === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(effect.slug) ? effect.slug : '',
      title: text(effect?.title, 200), released: text(effect?.released, 40), metric: text(effect?.metric, 300),
      before: text(effect?.before, 600), after: text(effect?.after, 600),
      verdict: VERDICTS.find((value) => value === effect?.verdict) ?? 'measuring', comment: text(effect?.comment, 1500),
    })),
    notes: readNotes(parsed?.notes),
    smartCube: readSmartCube(parsed?.smart_cube),
    searchTargets: readSearchTargets(parsed?.search_targets),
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
