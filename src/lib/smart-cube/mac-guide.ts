// What the web's guide to a cube's MAC address shows for this browser: its own
// scheme for its internal pages (Edge's are edge://, which a site cannot open,
// so they are copied). Pure, so it can be checked with sample user agents.

export type MacGuideBrowser = 'chrome' | 'edge';

export interface MacGuideEnvironment {
  browser: MacGuideBrowser;
  /** The browser's name as shown in the steps. */
  browserName: string;
}

export function macGuideEnvironment(userAgent: string): MacGuideEnvironment {
  const edge = /Edg(A|iOS)?\//.test(userAgent);
  return {
    browser: edge ? 'edge' : 'chrome',
    browserName: edge ? 'Edge' : 'Chrome',
  };
}

/** The flag that lets the browser read a cube's advertisements, so its MAC. */
export const flagsUrl = (browser: MacGuideBrowser) => `${browser}://flags/#enable-experimental-web-platform-features`;
