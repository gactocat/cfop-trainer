// What the web's guide to a cube's MAC address shows for this browser and
// system: its own scheme for its internal pages (Edge's are edge://, which a
// site cannot open, so they are copied), and the ways to the MAC in the order
// that suits the system. Pure, so it can be checked with sample user agents.

export type MacGuideBrowser = 'chrome' | 'edge';
export type MacGuideOs = 'windows' | 'android' | 'mac' | 'chromeos' | 'linux' | 'other';
/**
 * A way to the MAC: `internals`, the browser's Bluetooth page, whose
 * Manufacturer Data for the cube holds its MAC (every system; the Address
 * column is made up on a Mac); `flag`, let the browser read it itself;
 * `app`, copy it from the iOS app.
 */
export type MacGuideWay = 'internals' | 'flag' | 'app';

export interface MacGuideEnvironment {
  browser: MacGuideBrowser;
  /** The browser's name as shown in the steps. */
  browserName: string;
  os: MacGuideOs;
  /** The ways, the first the one to try first here. */
  ways: readonly MacGuideWay[];
}

function osOf(userAgent: string): MacGuideOs {
  if (/Android/.test(userAgent)) return 'android';
  if (/CrOS/.test(userAgent)) return 'chromeos';
  if (/Windows/.test(userAgent)) return 'windows';
  if (/Macintosh|Mac OS X/.test(userAgent)) return 'mac';
  if (/Linux/.test(userAgent)) return 'linux';
  return 'other';
}

/**
 * Whether the released iOS app shows the MAC, so the guide offers copying it
 * from there. 1.0 (build 7), on the App Store since 2026-12-28, does not: its
 * dialog shows the MAC with a copy button from 1.1 on. Set this to true once
 * 1.1 is out (docs/app-store/updates.md); the tab and its words are kept.
 */
export const IOS_APP_RELEASED = false;

export function macGuideEnvironment(userAgent: string): MacGuideEnvironment {
  const edge = /Edg(A|iOS)?\//.test(userAgent);
  const os = osOf(userAgent);
  return {
    browser: edge ? 'edge' : 'chrome',
    browserName: edge ? 'Edge' : 'Chrome',
    os,
    ways: ['internals', 'flag', ...(IOS_APP_RELEASED ? ['app'] as const : [])],
  };
}

/** The flag that lets the browser read a cube's advertisements, so its MAC. */
export const flagsUrl = (browser: MacGuideBrowser) => `${browser}://flags/#enable-experimental-web-platform-features`;

/** The browser's Bluetooth page: a scan there lists each device's Manufacturer Data. */
export const internalsUrl = (browser: MacGuideBrowser) => `${browser}://bluetooth-internals/#devices`;
