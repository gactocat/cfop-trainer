// Product analytics for the website: PostHog, cookie-less, next to Vercel Web
// Analytics' page views. Every event the app sends is listed in
// `AnalyticsEvents` below and in docs/analytics.md; `track` takes nothing
// else. Nothing is sent from the iOS app (the export leaves the library out),
// without a project key, from any host but cfop.app (local, preview
// deployments) or from a developer (dev_users, or developer mode on this
// device). Events carry no email address, account ID or smart cube
// identifier, and no one is identified: PostHog counts visitors by a hash it
// makes on its servers.

import type { PostHog } from 'posthog-js';
import type { Locale } from '@/i18n/messages';
import type { AufStart } from '@/lib/auf-start';
import { getDevModeSnapshot, subscribeDevMode } from '@/lib/dev-mode/dev-mode-settings';
import { getDeveloperSnapshot, subscribeDeveloper } from '@/lib/dev-mode/developer-store';
import { getPersistenceSnapshot, subscribePersistence } from '@/lib/persistence';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { SITE_URL } from '@/lib/site-metadata';
import type { Practice } from '@/types/practice';
import type { SmartCubeBrand, SmartCubeProtocolId } from '@/lib/smart-cube/cube-protocol';

type Scope = 'random' | 'case';
type From = 'result' | 'record';

/** Every event the app sends, with its properties. See docs/analytics.md. */
export interface AnalyticsEvents {
  smart_cube_connected: { model: string | null; brand: SmartCubeBrand; protocol: SmartCubeProtocolId; screen: string };
  smart_cube_connect_failed: {
    brand: SmartCubeBrand | null;
    protocol: SmartCubeProtocolId | null;
    stage: 'not_found' | 'mac_needed' | 'decrypt_failed' | 'unsupported' | 'timeout' | 'bluetooth_off' | 'bluetooth_denied' | 'failed';
  };
  smart_cube_disconnected: { reason: 'user' | 'lost' | 'other' };
  smart_cube_reconnect: { success: boolean };
  practice_started: { practice: Practice; scope: Scope; setup: boolean; smart_cube: boolean; auf: AufStart; auto_next: number | null };
  practice_attempt: { practice: Practice; scope: Scope; smart_cube: boolean; recognition: boolean };
  practice_session_viewed: { practice: Practice; scope: Scope };
  solve_started: { mode: SolveMode; smart_cube: boolean };
  solve_completed: { mode: SolveMode; smart_cube: boolean; penalty: 'none' | 'plus2' | 'dnf'; stages: boolean };
  solve_record_viewed: { mode: SolveMode };
  stats_opened: Record<string, never>;
  share_image: { mode: SolveMode; from: From; target?: 'x' | 'image' | 'link' }
    | { kind: 'practice'; practice: Practice; from: 'result' | 'session' | 'record'; target: 'x' | 'image' | 'link' };
  stage_optimal_opened: { stage: 'cross' | 'f2l' | 'oll' | 'pll'; moves_over_optimal: number };
  try_again: { mode: SolveMode; from: From | 'link' };
  solve_link_viewed: { mode: SolveMode } | { kind: 'practice'; practice: Practice };
  practice_attempt_viewed: { practice: Practice; scope: Scope };
  practice_time_viewed: { practice: Practice; cube: boolean };
  case_detail_viewed: { practice: Practice; case_id: string };
  algorithm_starred: { practice: Practice; case_id: string };
  case_set_saved: { practice: Practice; cases: number; updated: boolean };
  account_signed_up: Record<string, never>;
  account_signed_in: { method: 'password' | 'google' | 'apple' };
  account_deleted: Record<string, never>;
  language_changed: { language: Locale };
  theme_changed: { theme: 'system' | 'light' | 'dark' };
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

type Gate = 'open' | 'hold' | 'closed';
let client: PostHog | null = null;
let loading = false;
let started = false;
let holdSince: number | null = null;
let holdTimer: ReturnType<typeof setTimeout> | null = null;
const queue: { event: AnalyticsEvent; properties: object; at: Date }[] = [];

function developerDevice(): boolean {
  try { return window.localStorage.getItem(DEVELOPER_DEVICE_KEY) !== null; } catch { return false; }
}

function gate(): Gate {
  if (!BUILT_IN || typeof window === 'undefined' || window.location.hostname !== SITE_HOST) return 'closed';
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
  if (now === 'closed') queue.length = 0;
  if (now === 'hold' && holdTimer === null) {
    holdTimer = setTimeout(() => { holdTimer = null; flush(); }, HOLD_MS);
  }
  if (now !== 'open') return;
  if (!client) {
    void load();
    return;
  }
  for (const { event, properties, at } of queue.splice(0)) client.capture(event, properties, { timestamp: at });
}

/** URLs are sent as origin and path: queries carry record IDs, and the account page's hash sign-in tokens. */
function bare(value: unknown): unknown {
  if (typeof value !== 'string' || !/^https?:\/\//.test(value)) return value;
  try {
    const url = new URL(value);
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return value;
  }
}

function scrub(properties: Record<string, unknown> | undefined) {
  if (!properties) return;
  delete properties.$input_value;
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value === 'string') properties[key] = bare(value);
    else if ((key === '$set' || key === '$set_once') && value && typeof value === 'object') scrub(value as Record<string, unknown>);
  }
  // Links in autocaptured clicks.
  if (typeof properties.$elements_chain === 'string') {
    properties.$elements_chain = properties.$elements_chain.replace(/href="([^"]*)"/g, (_, href: string) => `href="${href.replace(/[?#].*$/, '')}"`);
  }
  if (Array.isArray(properties.$elements)) {
    for (const element of properties.$elements as Record<string, unknown>[]) {
      if (typeof element.attr__href === 'string') element.attr__href = element.attr__href.replace(/[?#].*$/, '');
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
  posthog.init(KEY, {
    api_host: HOST,
    // No cookie, localStorage or sessionStorage; visitors are counted by a
    // hash made on PostHog's servers (the project must allow cookieless
    // tracking, or it drops these events).
    cookieless_mode: 'always',
    persistence: 'memory',
    person_profiles: 'never',
    // Page views on every route change (the App Router uses the history API), and leaving a page.
    capture_pageview: 'history_change',
    capture_pageleave: true,
    // Clicks and form submits, without any text or attribute (input values are never taken).
    autocapture: { dom_event_allowlist: ['click', 'submit'], capture_copied_text: false, capture_value_css_selector_allowlist: [] },
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    // Measurement only: no recording, surveys, flags, heatmaps or anything loaded from PostHog.
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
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

/** Start: load PostHog once it is allowed to send (called once, from the root layout). */
export function startAnalytics() {
  if (started || !BUILT_IN || typeof window === 'undefined') return;
  started = true;
  subscribePersistence(flush);
  subscribeDeveloper(flush);
  subscribeDevMode(flush);
  flush();
}

/** Send one of the app's events (nothing when analytics is off here). */
export function track<E extends AnalyticsEvent>(event: E, properties: AnalyticsEvents[E]) {
  if (!BUILT_IN || typeof window === 'undefined') return;
  const now = gate();
  if (now === 'closed') return;
  if (now === 'open' && client) {
    client.capture(event, properties);
    return;
  }
  if (queue.length < QUEUE_MAX) queue.push({ event, properties, at: new Date() });
  flush();
}
