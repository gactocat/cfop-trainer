// Product analytics for the website: PostHog, cookie-less, next to Vercel Web
// Analytics' page views. Every event the app sends is listed in
// `AnalyticsEvents` below and in docs/analytics.md; `track` takes nothing
// else. None of it is sent from the iOS app, without a project key, from
// any host but cfop.app (local, preview deployments) or from a developer
// (dev_users, or developer mode on this device); the iOS app sends its
// errors and a smart cube's connection or failure only, from 1.1 on
// (native-error-tracking.ts). Events carry no email
// address, account ID or smart cube identifier, and no one is identified:
// PostHog counts visitors by a hash it makes on its servers. Each event
// carries `visitor_type` (new or returning) and `days_since_first_visit` (a
// range, never the date; visitor-type.ts), from the one thing kept on the
// device: the first visit's day.
// Heatmaps and uncaught errors go the same way (errors
// through `redact`); session replay runs on a second instance
// (analytics-replay.ts) that sends recordings only.

import type { PostHog } from 'posthog-js';
import type { Locale } from '@/i18n/messages';
import type { AufStart } from '@/lib/auf-start';
import type { LabelSort } from '@/lib/case-labels';
import { getDevModeSnapshot, subscribeDevMode } from '@/lib/dev-mode/dev-mode-settings';
import { getDeveloperSnapshot, subscribeDeveloper } from '@/lib/dev-mode/developer-store';
import { getPersistenceSnapshot, subscribePersistence } from '@/lib/persistence';
import { getSnapshot as getCubeSettings } from '@/lib/smart-cube-settings-store';
import { countedPage } from '@/lib/counted-page';
import { withoutShareLinkIds } from '@/lib/share-link/share-link';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { SITE_URL } from '@/lib/site-metadata';
import { firstVisit, type FirstVisit } from '@/lib/visitor-type';
import type { Practice } from '@/types/practice';
import type { SmartCubeBrand, SmartCubeProtocolId } from '@/lib/smart-cube/cube-protocol';
import type { BluetoothOs, SmartCubeUnsupported } from '@/lib/smart-cube/support';
import type { UnsupportedKind } from '@/lib/smart-cube/unsupported-kind';

type Scope = 'random' | 'case';
/**
 * The smart cube connected while timing, so its figures split by brand:
 * null for both when timed by hand or with no real cube connected (the model
 * also until the cube has said it).
 */
interface SmartCubeKind { brand: SmartCubeBrand | null; model: string | null }
type From = 'result' | 'record';

/** Every event the app sends, with its properties. See docs/analytics.md. */
export interface AnalyticsEvents {
  smart_cube_connected: {
    model: string | null; brand: SmartCubeBrand; protocol: SmartCubeProtocolId; screen: string; flag: boolean;
    /** This page load's attempt, from 1, and how it was started (as on a failure). */
    attempt: number;
    via: 'chooser' | 'field' | 'reconnect';
    platform: 'web';
  };
  smart_cube_connect_failed: {
    brand: SmartCubeBrand | null;
    protocol: SmartCubeProtocolId | null;
    stage: 'not_found' | 'mac_needed' | 'decrypt_failed' | 'unsupported' | 'timeout' | 'bluetooth_off' | 'bluetooth_denied' | 'failed';
    /** With `unsupported`: what the device is, one of a fixed list (never its name, MAC or UUIDs); null otherwise. */
    unsupported_kind: UnsupportedKind | null;
    /** This page load's attempt, from 1. */
    attempt: number;
    via: 'chooser' | 'field' | 'reconnect';
    /** The browser reads advertisements (Chrome's experimental flag). */
    flag: boolean;
    platform: 'web';
  };
  smart_cube_connect_step:
    | { step: 'dialog_opened'; source: 'home' | 'toolbar' | 'monitor' | 'auto' }
    | { step: 'model_picked'; brand: SmartCubeBrand | 'unknown' }
    | { step: 'chooser_opened' }
    | {
      step: 'chooser_closed'; result: 'picked' | 'cancelled' | 'error'; error_name: string | null;
      /** How long the chooser was open: the browser never says whether it listed a cube. */
      open_for: '<3s' | '3-10s' | '10-30s' | '30s+';
      /** Bluetooth was on (navigator.bluetooth.getAvailability), null when the browser cannot say. */
      bluetooth: boolean | null;
    }
    | { step: 'bluetooth_unavailable'; reason: 'no_web_bluetooth'; detail: SmartCubeUnsupported }
    | { step: 'bluetooth_unavailable'; reason: 'off'; detail: 'availability' | 'no_adapter' }
    | { step: 'bluetooth_unavailable'; reason: 'denied'; detail: 'SecurityError' | 'NotAllowedError' | 'policy' }
    /** The dialog's steps to turn Bluetooth on, once per page load for each way it was found off. */
    | { step: 'bluetooth_guide_shown'; os: BluetoothOs; found: 'availability' | 'no_adapter' }
    /** Try again under those steps: Bluetooth on (on to the chooser or the brands) or still off; whether the check below was shown. */
    | { step: 'bluetooth_retry'; os: BluetoothOs; result: 'on' | 'still_off'; check_shown: boolean }
    /**
     * The guide shows how to tell the device has no Bluetooth and the other ways (a USB adapter, an
     * Android phone), once per page load: Chrome found no adapter where that is what off means, or
     * Try again found it still off twice in a row.
     */
    | { step: 'bluetooth_check_shown'; os: BluetoothOs; why: 'no_adapter' | 'still_off' }
    | { step: 'mac_shown' }
    | { step: 'mac_guide_opened'; way: 'internals' | 'flag' | 'app' }
    | { step: 'mac_submitted'; format: 'colons' | 'dashes' | 'plain' | 'mixed' | 'manufacturer_data' | 'invalid'; tail_matches: boolean | null }
    | { step: 'verify_shown' }
    | { step: 'verify_passed' };
  smart_cube_disconnected: { reason: 'user' | 'lost' | 'other' };
  smart_cube_reconnect: { success: boolean };
  practice_started: { practice: Practice; scope: Scope; setup: boolean; smart_cube: boolean; auf: AufStart; auto_next: number | null; label: LabelSort | null };
  practice_attempt: { practice: Practice; scope: Scope; smart_cube: boolean; recognition: boolean; label: LabelSort | null } & SmartCubeKind;
  practice_session_viewed: { practice: Practice; scope: Scope };
  solve_started: { mode: SolveMode; smart_cube: boolean } & SmartCubeKind;
  solve_completed: { mode: SolveMode; smart_cube: boolean; penalty: 'none' | 'plus2' | 'dnf'; stages: boolean } & SmartCubeKind;
  solve_record_viewed: { mode: SolveMode };
  stats_opened: Record<string, never>;
  /** `short_link`: whether the link given was a short one (share-link/); none with `image`, which gives no link. */
  share_image: { mode: SolveMode; from: From; target?: 'x' | 'image' | 'link'; short_link?: boolean }
    | { kind: 'practice'; practice: Practice; from: 'result' | 'session' | 'record'; target: 'x' | 'image' | 'link'; short_link?: boolean };
  stage_optimal_opened: { stage: 'cross' | 'f2l' | 'oll' | 'pll'; moves_over_optimal: number };
  try_again: { mode: SolveMode; from: From | 'link' };
  solve_link_viewed: ({ mode: SolveMode } | { kind: 'practice'; practice: Practice }) & { short_link: boolean };
  practice_attempt_viewed: { practice: Practice; scope: Scope };
  practice_time_viewed: { practice: Practice; cube: boolean };
  case_detail_viewed: { practice: Practice; case_id: string };
  algorithm_starred: { practice: Practice; case_id: string };
  /** An own label made or edited (a saved set of cases, as it was called before). */
  case_set_saved: { practice: Practice; cases: number; updated: boolean };
  /** A label given to cases or taken off them; `cases`, how many it changed. */
  case_label_changed: { practice: Practice; label: Exclude<LabelSort, '2look'>; change: 'added' | 'removed'; cases: number; from: 'case' | 'list' };
  /** The list opened to choose a label's cases (`selected`: cases without a label). */
  case_label_picking_opened: { practice: Practice; label: Exclude<LabelSort, '2look'> | 'selected'; from: 'menu' | 'empty' | 'new' };
  /** What a list shows, chosen in its menu; `selected`: the cases selected without a label. */
  case_label_chosen: { practice: Practice; label: LabelSort | 'all' | 'selected'; cases: number };
  account_signed_up: { method: 'password' | 'google' | 'apple' };
  account_signed_in: { method: 'password' | 'google' | 'apple' };
  account_deleted: Record<string, never>;
  language_changed: { language: Locale };
  theme_changed: { theme: 'system' | 'light' | 'dark' };
  /**
   * One 3D cube's field measurement, sent once it is gone or the page is
   * hidden (cube-perf.ts). A cube gone before its first draw has no look or
   * frame fields, only how long it was on the page.
   */
  cube_perf: {
    screen: 'case' | 'solve' | 'practice' | 'replay' | 'drill' | 'live' | 'other';
    /** `unknown` when no cube had drawn on this page yet (a cube gone before its first draw). */
    renderer: 'gpu' | 'software' | 'unknown';
    /** The GPU's maker only, never the renderer's name; `unknown` when the browser hides it. */
    gpu_class: 'apple' | 'adreno' | 'mali' | 'powervr' | 'intel' | 'nvidia' | 'amd' | 'other' | 'unknown';
    /** The look drawn (cube-look.ts): `A2` on a software renderer and on half of PowerVR's page loads, else `e`; null with `renderer: unknown`. */
    look: 'e' | 'A2' | null;
    context_lost: boolean;
    /** The page was hidden, frozen or left while the cube was on it (a frame across that is not counted). */
    page_hidden: boolean;
    dpr: '1' | '1.5' | '2' | '3';
    /** Shown flat on purpose, WebGL refused or its drawing lost for good (webgl-fallback.ts). */
    flat: boolean;
  } & ({
    drawn: true;
    /** The lit shader is in use and compiled; null where A2 is drawn (the flat look by design). */
    look_ok: boolean | null;
    first_cube_ms: number;
    first_frame_ms: number;
    frames: number;
    frames_over_25ms: number;
    longest_frame_ms: number;
    /** What the longest frame was (cube-perf.ts FramePhase) and when it ended, ms after the cube was made; null with no frames. */
    longest_frame_phase: 'first_draw' | 'turn' | 'turn_start' | null;
    longest_frame_at_ms: number | null;
    frames_over_100ms: number;
    /** The frames' median and p95 in 1 ms steps (a bucket's upper end, 128 for longer); null with no frames. */
    median_frame_ms: number | null;
    p95_frame_ms: number | null;
  } | {
    drawn: false;
    /** From the player's creation to its leaving the page (or the page being hidden). */
    mounted_ms: number;
    /** With `flat`: from its creation to its flat drawing. */
    first_flat_ms?: number;
  });
}
export type AnalyticsEvent = keyof AnalyticsEvents;

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? '';
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com';
/** Set at build time: never in the iOS export, never without a key. */
const BUILT_IN = process.env.NEXT_PUBLIC_NATIVE_APP !== '1' && KEY !== '';
const SITE_HOST = new URL(SITE_URL).hostname;
/** This device has had a developer signed in: it sends nothing, signed in or not. */
const DEVELOPER_DEVICE_KEY = 'cfop:analytics-developer-device:v1';
/** How long events wait for the database to say whether the account signed in is a developer. */
const HOLD_MS = 15_000;
const QUEUE_MAX = 50;

export type Gate = 'open' | 'hold' | 'closed';
let client: PostHog | null = null;
let loading = false;
let started = false;
let holdSince: number | null = null;
let holdTimer: ReturnType<typeof setTimeout> | null = null;
let replay: typeof import('@/lib/analytics-replay') | null = null;
let recordingScheduled = false;
/** Recording starts this long after PostHog, when the page is idle, so it never weighs on the first paint. */
const REPLAY_DELAY_MS = 3000;
const queue: { event: AnalyticsEvent; properties: object; at: Date }[] = [];

function developerDevice(): boolean {
  try { return window.localStorage.getItem(DEVELOPER_DEVICE_KEY) !== null; } catch { return false; }
}

function gate(): Gate {
  if (!BUILT_IN || typeof window === 'undefined' || window.location.hostname !== SITE_HOST) return 'closed';
  return audienceGate();
}

/**
 * Whether whoever uses this device may be counted: never a developer
 * (dev_users, or developer mode on this device); held while unsure. Also
 * used by the iOS app's error reports (native-error-tracking.ts).
 */
export function audienceGate(): Gate {
  if (getDevModeSnapshot() || developerDevice()) return 'closed';
  const { mode, userId } = getPersistenceSnapshot();
  const answer = getDeveloperSnapshot();
  if (userId && answer.userId === userId && answer.developer) {
    try { window.localStorage.setItem(DEVELOPER_DEVICE_KEY, '1'); } catch { /* closed for this visit */ }
    return 'closed';
  }
  // Until the session is read, and while a signed-in account has not been
  // answered for, events wait (for HOLD_MS at most).
  const unsure = mode === 'boot' || (userId !== null && answer.userId !== userId);
  if (!unsure) {
    holdSince = null;
    return 'open';
  }
  holdSince ??= Date.now();
  return Date.now() - holdSince < HOLD_MS ? 'hold' : 'open';
}

function flush() {
  const now = gate();
  if (now === 'closed') {
    queue.length = 0;
    replay?.stopReplay();
  }
  if (now === 'hold' && holdTimer === null) {
    holdTimer = setTimeout(() => { holdTimer = null; flush(); }, HOLD_MS);
  }
  if (now !== 'open') return;
  if (!client) {
    void load();
    return;
  }
  for (const { event, properties, at } of queue.splice(0)) client.capture(event, properties, { timestamp: at });
  if (!recordingScheduled) {
    recordingScheduled = true;
    const loaded = client;
    window.setTimeout(() => {
      const later = () => void startRecording(loaded);
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(later, { timeout: 5000 });
      else later();
    }, REPLAY_DELAY_MS);
  }
}

/** URLs are sent as origin and path: queries carry record IDs, and the account page's hash sign-in tokens. A short link's page is /s and Stats under Full Solve /stats, in a path alone too ($pathname). */
export function bare(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (!/^https?:\/\//.test(value)) return countedPage(value);
  try {
    const url = new URL(value);
    url.search = '';
    url.hash = '';
    return countedPage(url.href);
  } catch {
    return value;
  }
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const MAC = /\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\b|\b[0-9a-f]{12}\b/gi;
/** Smart cubes' advertised names (protocols.ts), which end with part of the MAC. */
const CUBE_NAME = /\b(?:GAN|MG|AiCube|WCU_MY3|QY-QYSC|XMD-Tornado|GoCube|Rubik|Gi(?=[A-Z0-9])|Hi-|Mi Smart)[\w-]*/g;

/** Names and MACs of the cubes this device has connected, as the settings keep them. */
export function knownCubeWords(): string[] {
  const { macs, lastCube } = getCubeSettings();
  return [...Object.keys(macs), ...Object.values(macs), lastCube?.name ?? ''].filter((word) => word.length >= 4);
}

/** An error's text without an email address, an ID, a short link's id, or a smart cube's name or MAC. */
export function redact(text: string, cubeWords: readonly string[]): string {
  let out = withoutShareLinkIds(text);
  for (const word of cubeWords) out = out.split(word).join('[cube]');
  return out.replace(EMAIL, '[email]').replace(UUID, '[id]').replace(MAC, '[mac]').replace(CUBE_NAME, '[cube]');
}

/** A stack frame's script: the app's own files, kept as they are so they map to source. */
const SCRIPT_KEYS = new Set(['filename', 'abs_path', 'chunk_id']);

function redactDeep(value: unknown, cubeWords: readonly string[], key = ''): unknown {
  if (typeof value === 'string') return SCRIPT_KEYS.has(key) ? bare(value) : redact(bare(value) as string, cubeWords);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, cubeWords));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, redactDeep(item, cubeWords, name)]));
  }
  return value;
}

/** An event's properties as they may be sent: URLs bare, errors redacted (also the iOS app's, native-error-tracking.ts). */
export function scrub(properties: Record<string, unknown> | undefined) {
  if (!properties) return;
  delete properties.$input_value;
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value === 'string') properties[key] = bare(value);
    else if ((key === '$set' || key === '$set_once') && value && typeof value === 'object') scrub(value as Record<string, unknown>);
  }
  // Links in autocaptured clicks.
  if (typeof properties.$elements_chain === 'string') {
    properties.$elements_chain = properties.$elements_chain.replace(/href="([^"]*)"/g, (_, href: string) => `href="${countedPage(href.replace(/[?#].*$/, ''))}"`);
  }
  if (Array.isArray(properties.$elements)) {
    for (const element of properties.$elements as Record<string, unknown>[]) {
      if (typeof element.attr__href === 'string') element.attr__href = countedPage(element.attr__href.replace(/[?#].*$/, ''));
    }
  }
  // Heatmaps: points are kept per page URL.
  const heatmap = properties.$heatmap_data;
  if (heatmap && typeof heatmap === 'object') {
    const byPage: Record<string, unknown[]> = {};
    for (const [url, points] of Object.entries(heatmap as Record<string, unknown[]>)) {
      const page = bare(url) as string;
      byPage[page] = [...(byPage[page] ?? []), ...(Array.isArray(points) ? points : [])];
    }
    properties.$heatmap_data = byPage;
  }
  // Errors: messages and stacks can quote anything the app held.
  const cubeWords = Object.keys(properties).some((key) => key.startsWith('$exception')) ? knownCubeWords() : null;
  if (cubeWords) {
    for (const key of Object.keys(properties)) {
      if (key.startsWith('$exception')) properties[key] = redactDeep(properties[key], cubeWords);
    }
  }
}

async function load() {
  if (loading || client) return;
  loading = true;
  // The condition is known at build time, so the iOS export has no chunk for the library.
  let posthog: PostHog | null = null;
  try {
    posthog = process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? null : (await import('posthog-js')).default;
  } catch {
    // Offline, or the chunk is gone after a deploy: tried again with the next event.
  }
  if (!posthog) {
    loading = false;
    return;
  }
  // Read (and on a first visit written) only here, once sending is allowed:
  // never on the iOS app or a developer's device.
  let visitor: FirstVisit = { visitor_type: 'unknown', days_since_first_visit: 'unknown' };
  try { visitor = firstVisit(window.localStorage); } catch { /* storage blocked */ }
  posthog.init(KEY, {
    api_host: HOST,
    // No cookie, localStorage or sessionStorage of PostHog's own; visitors are counted by a
    // hash made on PostHog's servers (the project must allow cookieless
    // tracking, or it drops these events).
    cookieless_mode: 'always',
    persistence: 'memory',
    person_profiles: 'never',
    // Before the first page view is captured.
    loaded: (instance) => { instance.register({ ...visitor }); },
    // Page views on every route change (the App Router uses the history API), and leaving a page.
    capture_pageview: 'history_change',
    capture_pageleave: true,
    // Clicks and form submits, without any text or attribute (input values are never taken).
    autocapture: { dom_event_allowlist: ['click', 'submit'], capture_copied_text: false, capture_value_css_selector_allowlist: [] },
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    // Heatmaps: where clicks land (scroll depth rides on page views and page
    // leaves). Errors: uncaught exceptions and unhandled rejections, never the
    // console. Both are built into posthog-js; nothing is loaded from PostHog.
    // Dead clicks, which heatmaps would fetch as a script, are left out.
    capture_heatmaps: true,
    capture_exceptions: { capture_unhandled_errors: true, capture_unhandled_rejections: true, capture_console_errors: false },
    // No recording here: posthog-js does not record under cookieless_mode
    // 'always'. A second instance does (analytics-replay.ts). No surveys,
    // flags or anything loaded from PostHog.
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    capture_dead_clicks: false,
    capture_performance: false,
    disable_external_dependency_loading: true,
    before_send: (event) => {
      if (!event || gate() !== 'open') return null;
      scrub(event.properties);
      return event;
    },
  });
  client = posthog;
  loading = false;
  flush();
}

/** Session replay (analytics-replay.ts), on a second instance, for visitors who may send. */
async function startRecording(posthog: PostHog) {
  if (gate() !== 'open') return;
  try {
    // As posthog-js: the iOS export has no chunk for it.
    replay = process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? null : await import('@/lib/analytics-replay');
    await replay?.startReplay(posthog, {
      key: KEY,
      host: HOST,
      open: () => gate() === 'open',
      redact,
      bare: (url) => bare(url) as string,
      cubeWords: knownCubeWords,
    });
  } catch {
    // Offline, or the chunk is gone after a deploy: this page goes unrecorded.
  }
}

/** Start: load PostHog once it is allowed to send (called once, from the root layout). */
export function startAnalytics() {
  if (started || !BUILT_IN || typeof window === 'undefined') return;
  started = true;
  subscribePersistence(flush);
  subscribeDeveloper(flush);
  subscribeDevMode(flush);
  flush();
}

/**
 * Send one of the app's events (nothing when analytics is off here).
 * `now`: the page is being hidden or left, so it goes by beacon at once.
 */
export function track<E extends AnalyticsEvent>(event: E, properties: AnalyticsEvents[E], options?: { now?: boolean }) {
  if (!BUILT_IN || typeof window === 'undefined') return;
  const now = gate();
  if (now === 'closed') return;
  if (now === 'open' && client) {
    client.capture(event, properties, options?.now ? { send_instantly: true, transport: 'sendBeacon' } : undefined);
    return;
  }
  if (queue.length < QUEUE_MAX) queue.push({ event, properties, at: new Date() });
  flush();
}
