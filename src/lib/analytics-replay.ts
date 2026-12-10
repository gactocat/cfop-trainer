// Session replay for the website, loaded by analytics.ts once PostHog has
// started and the page is idle. The counting instance stays cookie-less
// (cookieless_mode 'always'), and posthog-js records nothing there, so a
// second, named instance records and sends nothing else: no page views,
// clicks, heatmaps or errors, and before_send lets only `$snapshot` through,
// so the events table and the visitor numbers are as they were. It keeps no
// cookie and nothing on the device either (persistence 'memory'): its
// session is the page's, and a reload starts another recording.
//
// It pauses while a solve or practice is timed (timer-focus.ts: held,
// inspecting, running) and picks up when the result shows, so the timer and
// the smart cube's turns are never recorded or slowed. Inputs are masked,
// text and attributes pass through `redact` (email addresses, IDs, smart cube
// names and MACs), the timer's digits and the scramble's moves (changed by
// every turn of a smart cube) are blocked, and the canvas (the 3D cube), the
// console and the network are not recorded. The recorder is
// bundled (posthog-js/dist/lazy-recorder): nothing is loaded from PostHog.
// The project's "Record user sessions" switch turns it off without a deploy.

import type { PostHog } from 'posthog-js';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';
import { getSnapshot as getCube, subscribe as subscribeCube } from '@/lib/smart-cube-store';

export interface ReplayOptions {
  key: string;
  host: string;
  /** Whether this visitor may send (analytics.ts's gate). */
  open: () => boolean;
  /** A text without an email address, an ID, or a smart cube's name or MAC (`words` too). */
  redact: (text: string, words: readonly string[]) => string;
  /** The names and MACs of the cubes this device has connected. */
  cubeWords: () => string[];
  /** A URL as origin and path. */
  bare: (url: string) => string;
}

export const REPLAY_INSTANCE = 'replay';
/** Parts never recorded: the timer's digits, the scramble's moves (each turn changes them), and anything marked. */
const BLOCK = '[data-ui="TimerDigits"], [data-ui="ScrambleMoves"], [data-replay-block]';
/** Shown as stars: an account's email address and the like, marked where they are drawn. */
const PRIVATE = '[data-private]';
/** Attributes that carry no text worth redacting. */
const PLAIN_ATTRIBUTES = new Set(['class', 'style', 'd', 'viewBox', 'points', 'transform', 'fill', 'stroke', 'width', 'height', 'role', 'type', 'id', 'for', 'data-ui']);

let replay: PostHog | null = null;
let stopped = false;
let resume: number | null = null;
/** Cube names and MACs to hide, kept up to date as cubes connect. */
let words: string[] = [];

const idle = (run: () => void, timeout: number) =>
  typeof window.requestIdleCallback === 'function'
    ? window.requestIdleCallback(run, { timeout })
    : window.setTimeout(run, 1);
const cancelIdle = (id: number) =>
  typeof window.cancelIdleCallback === 'function' ? window.cancelIdleCallback(id) : window.clearTimeout(id);

/** Recording follows the timer: off while it is focused, back once it is not (when the page is idle). */
function followTimer() {
  if (!replay || stopped) return;
  if (resume !== null) { cancelIdle(resume); resume = null; }
  if (getTimerFocus()) {
    replay.stopSessionRecording();
    return;
  }
  resume = idle(() => {
    resume = null;
    if (replay && !stopped && !getTimerFocus()) replay.startSessionRecording();
  }, 2000);
}

function stars(text: string) {
  return text.replace(/\S/g, '*');
}

/** rrweb events whose data names the page: Meta (4) and the custom events PostHog adds (5). */
function bareSnapshot(data: unknown, bare: (url: string) => string) {
  if (!Array.isArray(data)) return;
  for (const item of data as { type?: number; data?: Record<string, unknown> }[]) {
    if (!item || (item.type !== 4 && item.type !== 5) || !item.data) continue;
    if (typeof item.data.href === 'string') item.data.href = bare(item.data.href);
    const payload = item.data.payload as Record<string, unknown> | undefined;
    if (payload && typeof payload === 'object') {
      for (const [key, value] of Object.entries(payload)) {
        if (typeof value === 'string' && /^https?:\/\//.test(value)) payload[key] = bare(value);
      }
    }
  }
}

/** Start recording (once), with the recorder bundled into the page. */
export async function startReplay(posthog: PostHog, options: ReplayOptions) {
  if (replay) return;
  await import('posthog-js/dist/lazy-recorder');
  const { key, host, open, bare, cubeWords } = options;
  let seen = '';
  const updateWords = () => {
    const { deviceName, link } = getCube();
    const now = `${deviceName ?? ''}\n${link?.mac ?? ''}`;
    if (now === seen && words.length > 0) return;
    seen = now;
    words = [...new Set([...cubeWords(), deviceName ?? '', link?.mac ?? ''])].filter((word) => word.length >= 4);
  };
  updateWords();
  subscribeCube(updateWords);
  const redact = (text: string) => (text.trim().length < 3 ? text : options.redact(text, words));
  replay = posthog.init(key, {
    api_host: host,
    // No cookie and no storage, and no person.
    persistence: 'memory',
    person_profiles: 'never',
    // Recording only: the counting instance sends everything else.
    capture_pageview: false,
    capture_pageleave: false,
    autocapture: false,
    rageclick: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
    capture_performance: false,
    disable_scroll_properties: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    // The project's replay settings come from its remote config (a JSON
    // request, no script); flags are never asked for.
    advanced_disable_feature_flags: true,
    advanced_disable_feature_flags_on_first_load: true,
    disable_external_dependency_loading: true,
    enable_recording_console_log: false,
    disable_session_recording: getTimerFocus(),
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: '*',
      maskTextFn: (text, element) => (element?.closest(PRIVATE) ? stars(text) : redact(text)),
      maskAttributeFn: (name, value, element) => {
        if (PLAIN_ATTRIBUTES.has(name)) return value;
        if (element?.closest(PRIVATE)) return stars(value);
        return redact(name === 'href' || name === 'src' ? bare(value) : value);
      },
      blockSelector: BLOCK,
      recordHeaders: false,
      recordBody: false,
      captureCanvas: { recordCanvas: false },
    },
    before_send: (event) => {
      if (!event || event.event !== '$snapshot' || !open()) return null;
      const properties = event.properties as Record<string, unknown>;
      for (const name of ['$current_url', '$referrer', '$initial_referrer', '$initial_current_url']) {
        if (typeof properties[name] === 'string') properties[name] = bare(properties[name] as string);
      }
      bareSnapshot(properties.$snapshot_data, bare);
      return event;
    },
  }, REPLAY_INSTANCE);
  subscribeTimerFocus(followTimer);
}

/** Stop for good on this page (a developer was found): nothing buffered is sent. */
export function stopReplay() {
  stopped = true;
  replay?.stopSessionRecording();
}
