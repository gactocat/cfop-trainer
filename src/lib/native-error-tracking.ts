// The apps' errors, to PostHog's error tracking: the iOS app's from version
// 1.1 on (1.0 declared no crash data to the App Store), the Android app's from
// its first on, in internal tests too. Uncaught errors and
// unhandled rejections (a React render error with no boundary reaches the
// page as one), as the website sends them. Besides them, only whether a smart
// cube connected or failed to (brand, model, stage), to count smart cube use
// in the app as on the website. Nothing else: no page views, other events,
// replay, heatmaps, autocapture, surveys or flags.
// Redacted as the website's (analytics.ts `scrub`: email addresses, IDs,
// smart cube names and MACs), no account ID, no person profile, nothing
// stored (cookieless, memory). Never from a developer (`audienceGate`).
// With the event: which app it is, its version and build, the system's
// version and the device's model. A debug build never sends: it logs each
// event as it would go (NativeBridge.debugLog) and drops it. See
// docs/analytics.md.

import type { PostHog, Properties } from 'posthog-js';
import { audienceGate, scrub } from '@/lib/analytics';
import { appInfo } from '@/lib/app-info';
import { versionAtLeast } from '@/lib/app-version';
import { appPlatform, isAndroidApp, NativeBridge, type NativeAppInfo } from '@/lib/native';
import type { SmartCubeBrand } from '@/lib/smart-cube/cube-protocol';

/** The first version of the iOS app whose App Privacy answers include crash data. */
export const ERRORS_FROM_VERSION = '1.1';
const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? '';
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com';
/** The app's own pages are capacitor://localhost/..., on Android https://localhost/...: their queries carry record IDs. */
const APP_URL_QUERY = /((?:capacitor|https):\/\/localhost[^\s?#"'()]*)[?#][^\s"'()]*/g;

let started = false;
let client: PostHog | null = null;

/** The only events the app sends: its errors, and a smart cube's connection or failure. */
export const NATIVE_EVENTS = ['$exception', 'smart_cube_connected', 'smart_cube_connect_failed'] as const;
export type NativeCubeEvent = 'smart_cube_connected' | 'smart_cube_connect_failed';
export interface NativeCubeProperties {
  brand: SmartCubeBrand | null;
  model: string | null;
  /** On a failure: where the attempt stopped. */
  stage?: string;
}

function bareAppUrls(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(APP_URL_QUERY, '$1');
  if (Array.isArray(value)) return value.map(bareAppUrls);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bareAppUrls(v)]));
  return value;
}

/** An event's properties as they may leave the device (URLs bare, no referrer, errors redacted). */
export function exceptionProperties(properties: Properties): Properties {
  const out = bareAppUrls(properties) as Properties;
  for (const key of ['$referrer', '$referring_domain', '$initial_referrer', '$initial_referring_domain']) delete out[key];
  scrub(out);
  return out;
}

/** A smart cube's connection or failure (smart-cube-store.ts); nothing from the iOS app before 1.1, in a debug build only logged. */
export function trackNativeCubeEvent(event: NativeCubeEvent, properties: NativeCubeProperties) {
  client?.capture(event, { ...properties, platform: appPlatform() });
}

/** Starts sending the app's errors when its version allows (native-runtime.ts). */
export async function startErrorTracking() {
  if (started) return;
  started = true;
  const info = await appInfo();
  if (!info) return;
  // The Android app's versions are counted apart, and an internal test's name is none.
  if (!isAndroidApp() && !versionAtLeast(info.version, ERRORS_FROM_VERSION)) return;
  if (!KEY && !info.debug) return;
  let posthog: PostHog;
  try {
    posthog = (await import('posthog-js')).default;
  } catch {
    return;
  }
  init(posthog, info);
  client = posthog;
  if (info.debug && info.testError) throwTestErrors(info.testError);
}

function init(posthog: PostHog, info: NativeAppInfo) {
  posthog.init(KEY || 'phc_debug_build', {
    api_host: HOST,
    cookieless_mode: 'always',
    persistence: 'memory',
    person_profiles: 'never',
    loaded: (instance) => {
      instance.register({
        app_platform: appPlatform(),
        $app_version: info.version,
        $app_build: info.build,
        $os_version: info.osVersion,
        $device_model: info.model,
        // No location looked up from the IP address (none is declared to either store).
        $geoip_disable: true,
      });
    },
    capture_exceptions: { capture_unhandled_errors: true, capture_unhandled_rejections: true, capture_console_errors: false },
    capture_pageview: false,
    capture_pageleave: false,
    autocapture: false,
    rageclick: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_performance: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    save_referrer: false,
    save_campaign_params: false,
    before_send: (event) => {
      if (!event || !(NATIVE_EVENTS as readonly string[]).includes(event.event) || audienceGate() !== 'open') return null;
      event.properties = exceptionProperties(event.properties);
      if (info.debug) {
        // Never sent from a debug build: shown in the device's log instead.
        // The log cuts long lines, so it goes in parts.
        const text = JSON.stringify({ event: event.event, properties: event.properties });
        for (let i = 0; i * 700 < text.length; i++) {
          void NativeBridge.debugLog({ message: `error-tracking ${event.uuid ?? ''} ${i} ${text.slice(i * 700, (i + 1) * 700)}` }).catch(() => {});
        }
        return null;
      }
      return event;
    },
  });
}

/** A debug build launched with -CFOPTestError <text> (Android: --es CFOPTestError <text>): an uncaught error and a rejection carrying it. */
function throwTestErrors(text: string) {
  window.setTimeout(() => { throw new Error(text); }, 3000);
  window.setTimeout(() => { void Promise.reject(new Error(`${text} (rejection)`)); }, 4000);
}
