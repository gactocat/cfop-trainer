// The device and app details the contact form shows and, with the box
// ticked, sends. Never a password, token, sign-in link, the account's
// email address or ID (the server takes the account from the session), a
// smart cube's name or MAC, or any record's content. Errors go through the
// same redaction as PostHog's.

import { knownCubeWords, redact } from '@/lib/analytics';
import type { InquiryContext } from '@/lib/inquiry/inquiry';
import { supportTrail } from '@/lib/inquiry/support-trail';
import { appInfo } from '@/lib/app-info';
import { appPlatform } from '@/lib/native';

/** What the screen knows: read by the form from its hooks. */
export interface ScreenFacts {
  locale: string;
  themeChoice: string;
  dark: boolean;
  signedIn: boolean;
  /** The model as PostHog gets it (`analyticsModel`): never the advertised name. */
  smartCube: { brand: string; protocol: string; model: string | null } | null;
  /** The form's own path, left out of the pages before it. */
  path: string;
}

/** The browser and system from a user agent string, as far as it says. */
export function readUserAgent(ua: string): Pick<InquiryContext, 'os' | 'osVersion' | 'browser' | 'browserVersion'> {
  const out: Pick<InquiryContext, 'os' | 'osVersion' | 'browser' | 'browserVersion'> = {};
  const version = (match: RegExpExecArray | null) => match?.[1]?.replace(/_/g, '.');
  let match: RegExpExecArray | null;
  if ((match = /(?:iPhone|CPU) OS (\d+[_.\d]*)/.exec(ua))) { out.os = /iPad/.test(ua) ? 'iPadOS' : 'iOS'; out.osVersion = version(match); }
  else if ((match = /Android (\d+[.\d]*)/.exec(ua))) { out.os = 'Android'; out.osVersion = version(match); }
  else if ((match = /Mac OS X (\d+[_.\d]*)/.exec(ua))) { out.os = 'macOS'; out.osVersion = version(match); }
  else if ((match = /Windows NT (\d+[.\d]*)/.exec(ua))) { out.os = 'Windows'; out.osVersion = version(match); }
  else if (/CrOS/.test(ua)) out.os = 'ChromeOS';
  else if (/Linux/.test(ua)) out.os = 'Linux';
  const browsers: [string, RegExp][] = [
    ['Edge', /Edg(?:A|iOS)?\/(\d+[.\d]*)/], ['Opera', /OPR\/(\d+[.\d]*)/], ['Samsung Internet', /SamsungBrowser\/(\d+[.\d]*)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+[.\d]*)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+[.\d]*)/], ['Safari', /Version\/(\d+[.\d]*).*Safari\//],
  ];
  for (const [name, pattern] of browsers) {
    if ((match = pattern.exec(ua))) { out.browser = name; out.browserVersion = match[1]; break; }
  }
  return out;
}

export async function collectInquiryContext(facts: ScreenFacts): Promise<InquiryContext> {
  const platform = appPlatform();
  const context: InquiryContext = { platform };
  if (platform !== 'web') {
    const info = await appInfo();
    if (info) {
      context.appVersion = info.version || undefined;
      context.appBuild = info.build || undefined;
      context.device = info.model || undefined;
      if (info.osVersion) { context.os = platform === 'android' ? 'Android' : 'iOS'; context.osVersion = info.osVersion; }
    }
    if (!context.osVersion) Object.assign(context, readUserAgent(navigator.userAgent));
  } else {
    context.buildId = process.env.NEXT_PUBLIC_BUILD_ID || process.env.NEXT_PUBLIC_APP_VERSION || undefined;
    Object.assign(context, readUserAgent(navigator.userAgent));
  }
  context.locale = facts.locale;
  context.theme = facts.themeChoice === 'system' ? `system (${facts.dark ? 'dark' : 'light'})` : facts.themeChoice;
  context.screen = { width: window.screen.width, height: window.screen.height };
  context.viewport = { width: window.innerWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio };
  context.signedIn = facts.signedIn;
  const cubeWords = knownCubeWords();
  context.smartCube = facts.smartCube;
  const trail = supportTrail(facts.path);
  if (trail.errors.length) context.errors = trail.errors.map((error) => redact(error, cubeWords));
  if (trail.pages.length) context.pages = trail.pages;
  return context;
}
