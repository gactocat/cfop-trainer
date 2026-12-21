// Developer mode on or off, kept on this device only (as the smart cube's
// settings are): it never enters the account document, whose keys the
// database checks. It matters only while a developer is signed in.
export const DEV_MODE_KEY = 'cfop:dev-mode:v1';

let cached: boolean | null = null;
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    const raw = window.localStorage.getItem(DEV_MODE_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    return typeof value === 'object' && value !== null && (value as { enabled?: unknown }).enabled === true;
  } catch {
    return false;
  }
}

export function getDevModeSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  cached ??= read();
  return cached;
}
export const getDevModeServerSnapshot = () => false;

export function subscribeDevMode(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_MODE_KEY) return;
  cached = null;
  listeners.forEach((listener) => listener());
}

export function setDevModeEnabled(enabled: boolean) {
  cached = enabled;
  try { window.localStorage.setItem(DEV_MODE_KEY, JSON.stringify({ enabled })); } catch { /* kept for this page */ }
  listeners.forEach((listener) => listener());
}

// The scales developer mode shows times at, for screenshots (shown-time.ts):
// recognition's and execution's, each a percent, 50 to 150 in steps of 5,
// 100 at first. Kept on this device only, as developer mode is; they matter
// only while developer mode is on. The key once held one percent for every
// time (`{ percent }`): read, it is both.
export const DEV_TIME_SCALE_KEY = 'cfop:dev-time-scale:v1';
export const TIME_PERCENTS = Array.from({ length: 21 }, (_, i) => 50 + i * 5);
export const DEFAULT_TIME_PERCENT = 100;

export interface TimePercents {
  recog: number;
  exec: number;
}
const DEFAULT_PERCENTS: TimePercents = { recog: DEFAULT_TIME_PERCENT, exec: DEFAULT_TIME_PERCENT };

let cachedPercents: TimePercents | null = null;
const percentListeners = new Set<() => void>();

const percentOf = (value: unknown): number | null => (typeof value === 'number' && TIME_PERCENTS.includes(value) ? value : null);

/** The stored percents: `{ recog, exec }`, or the one `{ percent }` from before as both. */
export function parseTimePercents(value: unknown): TimePercents {
  if (typeof value !== 'object' || value === null) return DEFAULT_PERCENTS;
  const { recog, exec, percent } = value as Record<string, unknown>;
  const both = percentOf(percent) ?? DEFAULT_TIME_PERCENT;
  return { recog: percentOf(recog) ?? both, exec: percentOf(exec) ?? both };
}

function readPercents(): TimePercents {
  try {
    const raw = window.localStorage.getItem(DEV_TIME_SCALE_KEY);
    return parseTimePercents(raw === null ? null : JSON.parse(raw));
  } catch {
    return DEFAULT_PERCENTS;
  }
}

export function getTimePercentsSnapshot(): TimePercents {
  if (typeof window === 'undefined') return DEFAULT_PERCENTS;
  cachedPercents ??= readPercents();
  return cachedPercents;
}
export const getTimePercentsServerSnapshot = () => DEFAULT_PERCENTS;

function onPercentStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_TIME_SCALE_KEY) return;
  cachedPercents = null;
  percentListeners.forEach((listener) => listener());
}

export function subscribeTimePercents(listener: () => void) {
  if (percentListeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onPercentStorage);
  percentListeners.add(listener);
  return () => {
    percentListeners.delete(listener);
    if (percentListeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onPercentStorage);
  };
}

/** Set one of the two percents (`part`), keeping the other. */
export function setTimePercent(part: keyof TimePercents, percent: number) {
  if (!TIME_PERCENTS.includes(percent)) return;
  const next = { ...getTimePercentsSnapshot(), [part]: percent };
  cachedPercents = next;
  try { window.localStorage.setItem(DEV_TIME_SCALE_KEY, JSON.stringify(next)); } catch { /* kept for this page */ }
  percentListeners.forEach((listener) => listener());
}

// The evaluation preview (solve-evaluation.ts): a look forced on every
// result judged while developer mode is on, so each can be seen without a
// solve that fast. Kept on this device only; 'none' leaves results as they are.
export const DEV_EVAL_PREVIEW_KEY = 'cfop:dev-eval-preview:v1';

/** The looks the preview forces: none, the time's three, or the stages' colours. */
export type EvaluationPreview = 'none' | 'good' | 'great' | 'best' | 'stages';
export const EVALUATION_PREVIEWS: readonly EvaluationPreview[] = ['none', 'good', 'great', 'best', 'stages'];

let cachedPreview: EvaluationPreview | null = null;
const previewListeners = new Set<() => void>();

function readPreview(): EvaluationPreview {
  try {
    const raw = window.localStorage.getItem(DEV_EVAL_PREVIEW_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    return EVALUATION_PREVIEWS.includes(value as EvaluationPreview) ? value as EvaluationPreview : 'none';
  } catch {
    return 'none';
  }
}

export function getEvalPreviewSnapshot(): EvaluationPreview {
  if (typeof window === 'undefined') return 'none';
  cachedPreview ??= readPreview();
  return cachedPreview;
}
export const getEvalPreviewServerSnapshot = (): EvaluationPreview => 'none';

export function subscribeEvalPreview(listener: () => void) {
  previewListeners.add(listener);
  return () => { previewListeners.delete(listener); };
}

export function setEvalPreview(preview: EvaluationPreview) {
  cachedPreview = preview;
  try { window.localStorage.setItem(DEV_EVAL_PREVIEW_KEY, JSON.stringify(preview)); } catch { /* kept for this page */ }
  previewListeners.forEach((listener) => listener());
}

// The sample data (sample-data.ts): records shown in place of the real ones
// on the Full Solve screens that read past solves, to see the app as another
// kind of user does. Kept on this device only; it matters only while
// developer mode is on. The real records are never touched.
export const DEV_SAMPLE_DATA_KEY = 'cfop:dev-sample-data:v1';

/** None, or someone who has practised for months without a smart cube. */
export type SampleData = 'none' | 'no-cube';
export const SAMPLE_DATA: readonly SampleData[] = ['none', 'no-cube'];

/** Every sample solve's id starts so; a real one's is a UUID. */
export const SAMPLE_ID_PREFIX = 'sample-';
/** Whether a solve is a sample's: it is never saved, changed or deleted. */
export const isSampleId = (id: string) => id.startsWith(SAMPLE_ID_PREFIX);

let cachedSample: SampleData | null = null;
const sampleListeners = new Set<() => void>();

function readSample(): SampleData {
  try {
    const raw = window.localStorage.getItem(DEV_SAMPLE_DATA_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    return SAMPLE_DATA.includes(value as SampleData) ? value as SampleData : 'none';
  } catch {
    return 'none';
  }
}

export function getSampleDataSnapshot(): SampleData {
  if (typeof window === 'undefined') return 'none';
  cachedSample ??= readSample();
  return cachedSample;
}
export const getSampleDataServerSnapshot = (): SampleData => 'none';

function onSampleStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_SAMPLE_DATA_KEY) return;
  cachedSample = null;
  sampleListeners.forEach((listener) => listener());
}

export function subscribeSampleData(listener: () => void) {
  if (sampleListeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onSampleStorage);
  sampleListeners.add(listener);
  return () => {
    sampleListeners.delete(listener);
    if (sampleListeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onSampleStorage);
  };
}

export function setSampleData(sample: SampleData) {
  cachedSample = sample;
  try { window.localStorage.setItem(DEV_SAMPLE_DATA_KEY, JSON.stringify(sample)); } catch { /* kept for this page */ }
  sampleListeners.forEach((listener) => listener());
}
