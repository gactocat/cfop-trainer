// An inquiry sent from the contact form (/contact) and what it may carry:
// shared by the form, which shows the context before it is sent, and the
// server's /api/inquiry, which keeps only these fields (whatever else comes)
// before saving it. Pure; see docs/support.md.

import type { AppPlatform } from '@/lib/native';

export const INQUIRY_CATEGORIES = ['bug', 'request', 'smart_cube', 'account', 'other'] as const;
export type InquiryCategory = (typeof INQUIRY_CATEGORIES)[number];

/** A message is up to this many characters (the table's limit). */
export const INQUIRY_MESSAGE_MAX = 4000;
const EMAIL_MAX = 254;
const TEXT_MAX = 120;
const ERROR_MAX = 300;
const ERRORS_KEPT = 5;
const PAGES_KEPT = 3;

/** The device and app details sent with an inquiry, when the sender leaves them on. */
export interface InquiryContext {
  platform: AppPlatform;
  /** The app's version and build number. */
  appVersion?: string;
  appBuild?: string;
  /** The website's build (its deployment). */
  buildId?: string;
  os?: string;
  osVersion?: string;
  browser?: string;
  browserVersion?: string;
  /** The device's model in the app: iOS's identifier (`iPhone17,1`), Android's name (`Pixel 9`). */
  device?: string;
  locale?: string;
  /** The theme chosen (`system`, `light`, `dark`) and the one shown. */
  theme?: string;
  screen?: { width: number; height: number };
  viewport?: { width: number; height: number; devicePixelRatio: number };
  signedIn?: boolean;
  /** The smart cube connected: never its name or MAC. */
  smartCube?: { brand: string; protocol: string; model: string | null } | null;
  /** The latest errors on this page, with addresses, IDs and cube names taken out. */
  errors?: string[];
  /** The pages open before the form, latest last (paths only). */
  pages?: string[];
}

/** What the form sends to /api/inquiry. */
export interface InquiryRequest {
  id: string;
  message: string;
  category: InquiryCategory | null;
  /** Read only when signed out: signed in, the account's address is used. */
  replyEmail: string | null;
  context: InquiryContext | null;
  /** Hidden from people; anything in it marks a bot. */
  website?: string;
}

export const isInquiryCategory = (value: unknown): value is InquiryCategory =>
  typeof value === 'string' && (INQUIRY_CATEGORIES as readonly string[]).includes(value);

export const isEmail = (value: string) => value.length <= EMAIL_MAX && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);

const text = (value: unknown, max = TEXT_MAX) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;
const size = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 100_000 ? Math.round(value * 100) / 100 : undefined;
/** A page's path without its query or hash (they can carry record IDs and sign-in tokens). */
const path = (value: unknown) => {
  const page = text(value, 200)?.replace(/[?#].*$/, '');
  return page?.startsWith('/') ? page : undefined;
};

/** Only the fields above, each checked and cut to length; anything else is dropped. */
export function cleanInquiryContext(value: unknown): InquiryContext | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const context: InquiryContext = { platform: raw.platform === 'ios' || raw.platform === 'android' ? raw.platform : 'web' };
  for (const key of ['appVersion', 'appBuild', 'buildId', 'os', 'osVersion', 'browser', 'browserVersion', 'device', 'locale', 'theme'] as const) {
    const field = text(raw[key]);
    if (field) context[key] = field;
  }
  const screen = raw.screen as Record<string, unknown> | undefined;
  if (screen && size(screen.width) !== undefined && size(screen.height) !== undefined) {
    context.screen = { width: size(screen.width)!, height: size(screen.height)! };
  }
  const viewport = raw.viewport as Record<string, unknown> | undefined;
  if (viewport && size(viewport.width) !== undefined && size(viewport.height) !== undefined) {
    context.viewport = { width: size(viewport.width)!, height: size(viewport.height)!, devicePixelRatio: size(viewport.devicePixelRatio) ?? 1 };
  }
  if (typeof raw.signedIn === 'boolean') context.signedIn = raw.signedIn;
  const cube = raw.smartCube as Record<string, unknown> | null | undefined;
  if (cube === null) context.smartCube = null;
  else if (cube && typeof cube === 'object' && text(cube.brand) && text(cube.protocol)) {
    context.smartCube = { brand: text(cube.brand, 20)!, protocol: text(cube.protocol, 20)!, model: text(cube.model, 60) ?? null };
  }
  if (Array.isArray(raw.errors)) {
    const errors = raw.errors.map((error) => text(error, ERROR_MAX)).filter((error): error is string => !!error).slice(-ERRORS_KEPT);
    if (errors.length) context.errors = errors;
  }
  if (Array.isArray(raw.pages)) {
    const pages = raw.pages.map(path).filter((page): page is string => !!page).slice(-PAGES_KEPT);
    if (pages.length) context.pages = pages;
  }
  return context;
}
