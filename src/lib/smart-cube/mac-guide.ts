// What the web's guide to a cube's MAC address shows for this browser and
// system: the browser's own scheme for its internal pages (Edge's are
// edge://, which a site cannot open, so they are copied) and the system's
// way to look the MAC up first. Pure, so it can be checked with sample user agents.

export type MacGuideBrowser = 'chrome' | 'edge';
/** Where `chrome://bluetooth-internals` shows the MAC ('other'), or where it takes Terminal too ('mac'). */
export type MacGuideSystem = 'other' | 'mac';

export interface MacGuideEnvironment {
  browser: MacGuideBrowser;
  /** The browser's name as shown in the steps. */
  browserName: string;
  system: MacGuideSystem;
}

export function macGuideEnvironment(userAgent: string): MacGuideEnvironment {
  const edge = /Edg(A|iOS)?\//.test(userAgent);
  return {
    browser: edge ? 'edge' : 'chrome',
    browserName: edge ? 'Edge' : 'Chrome',
    system: /Macintosh|Mac OS X/.test(userAgent) && !/iPhone|iPad|iPod/.test(userAgent) ? 'mac' : 'other',
  };
}

/** The flag that lets the browser read a cube's advertisements, so its MAC. */
export const flagsUrl = (browser: MacGuideBrowser) => `${browser}://flags/#enable-experimental-web-platform-features`;
export const bluetoothInternalsUrl = (browser: MacGuideBrowser) => `${browser}://bluetooth-internals`;
export const MAC_TERMINAL_COMMAND = 'system_profiler SPBluetoothDataType';
