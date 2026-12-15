import type { Metadata } from 'next';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { getOLLDefinition } from '@/data/oll-definitions';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { getPllDefinition } from '@/data/pll-definitions';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { MESSAGES } from '@/i18n/messages';
import { uniquePresets, type PresetAlgorithm } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { prefixAuf, splitF2LAuf } from '@/lib/f2l-auf';
import { OPEN_GRAPH, SITE_NAME } from '@/lib/site-metadata';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// Each page's title, description and canonical URL, for search engines and
// shared links. In English: the URL is the same in every language. A page
// with only someone's own data on it is `index: false`. The share image
// stays the app's (app/opengraph-image.png, app/twitter-image.png).

export function pageMetadata({ title, description, path, index = true }: {
  title: string;
  description: string;
  /** The page's path, without a query. */
  path: string;
  index?: boolean;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    ...(index ? {} : { robots: { index: false, follow: true } }),
    openGraph: { ...OPEN_GRAPH, title, description, url: path },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** A page with someone's own data (records, practice, account): not listed. */
export const privatePage = (title: string, path: string, description = PRIVATE_DESCRIPTION) =>
  pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path, index: false });

const PRIVATE_DESCRIPTION = 'Speedcubing practice for the CFOP method: F2L, OLL and PLL algorithms, random cases and a solve timer.';
const PRACTICE_LINE = 'Practice recognition and execution with a timer or a smart cube.';

const en = MESSAGES.en;

interface CaseFacts {
  /** As the app calls it: "Ga Perm", "OLL 23", "F2L Case 20". */
  name: string;
  group: string;
  presets: PresetAlgorithm[];
}

function caseFacts(practice: Practice, caseId: string): CaseFacts | null {
  if (practice === 'pll') {
    const def = getPllDefinition(caseId as PllId);
    return def ? { name: def.name, group: 'PLL', presets: uniquePresets(PRESET_ALGORITHMS[def.id].map(splitAuf)) } : null;
  }
  if (practice === 'oll') {
    const def = getOLLDefinition(caseId as OLLId);
    return def ? { name: def.name, group: en[`oll.category.${def.category}`], presets: uniquePresets(OLL_PRESET_ALGORITHMS[def.id].map(splitAuf)) } : null;
  }
  const def = getF2LDefinition(caseId as F2LId);
  return def ? { name: `F2L Case ${def.number}`, group: en[`f2l.category.${def.category}`], presets: uniquePresets(F2L_PRESET_ALGORITHMS[def.id].map(splitF2LAuf)) } : null;
}

/** The case's name as a page title calls it. */
export const caseName = (practice: Practice, caseId: string) => caseFacts(practice, caseId)?.name ?? caseId;

/**
 * A case's page: "Ga Perm Algorithms – PLL | CFOP Trainer", described by
 * its starred algorithm (a new list's: the first preset) and how many more.
 */
export function caseMetadata(practice: Practice, caseId: string): Metadata {
  const facts = caseFacts(practice, caseId);
  if (!facts) return {};
  const { name, group, presets } = facts;
  const title = practice === 'pll' ? `${name} Algorithms – PLL | ${SITE_NAME}` : `${name} Algorithms | ${SITE_NAME}`;
  const [first, ...rest] = presets;
  const more = rest.length === 0 ? '' : ` and ${rest.length} more algorithm${rest.length === 1 ? '' : 's'}`;
  const label = practice === 'pll' ? `${name} (PLL)` : `${name} (${group})`;
  const description = `${label}: ${prefixAuf(first.auf, first.rest)}${more}. ${PRACTICE_LINE}`;
  return pageMetadata({ title, description, path: `/${practice}/${encodeURIComponent(caseId)}` });
}

/** A list of every case: /pll, /oll, /f2l. */
const LIST_PAGE: Record<Practice, { title: string; description: string }> = {
  pll: {
    title: 'PLL Trainer – All 21 PLL Algorithms',
    description: 'All 21 PLL algorithms, each case on a 3D cube. Practice random PLL cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
  },
  oll: {
    title: 'OLL Trainer – All 57 OLL Algorithms',
    description: 'All 57 OLL algorithms, each case on a 3D cube. Practice random OLL cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
  },
  f2l: {
    title: 'F2L Trainer – All 41 F2L Cases and Algorithms',
    description: 'All 41 F2L cases with their algorithms, each on a 3D cube. Practice random F2L cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
  },
};

export function listMetadata(practice: Practice): Metadata {
  const { title, description } = LIST_PAGE[practice];
  return pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path: `/${practice}` });
}

// The full solve's page is the one named for the cube's timer: "Rubik's
// Cube" is how searchers say it (the site's own words otherwise say
// speedcubing, and the UI never names it).
const SOLVE_PAGE: Record<SolveMode, { title: string; description: string }> = {
  cfop: {
    title: "Rubik's Cube Timer – Speedcubing Timer with Smart Cube Splits",
    description: 'A free speedcubing timer for full CFOP solves: random-state scrambles, inspection, ao5 and ao12. As a smart cube timer, it splits each solve into cross, F2L pairs, OLL and PLL.',
  },
  cross: {
    title: 'Cross Trainer – Cross Practice Timer with the Shortest Crosses',
    description: 'Practice the CFOP cross from random-state scrambles with a timer, then see the shortest crosses for each scramble.',
  },
  f2l: {
    title: 'F2L Practice Timer – First Two Layers from a Solved Cross',
    description: 'Practice the first two layers from a solved cross: random scrambles, a timer, and with a smart cube each pair timed beside its fewest moves.',
  },
  ll: {
    title: 'Last Layer Trainer – OLL and PLL Practice Timer',
    description: 'Practice the last layer, OLL, PLL and the last AUF, from random scrambles with a timer or a smart cube.',
  },
};

/** A kind of solve: /solve/cfop and the others. */
export function solveMetadata(mode: SolveMode): Metadata {
  const { title, description } = SOLVE_PAGE[mode];
  return pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path: SOLVE_MODE[mode].href });
}
