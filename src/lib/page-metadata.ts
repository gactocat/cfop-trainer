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
import { JA_LIST_PAGE, JA_PRIVATE_DESCRIPTION, JA_SOLVE_PAGE, jaCaseGroup, jaCaseName } from '@/i18n/ja-pages';
import { hasLocalePages, localePath } from '@/lib/locale-path';
import { OPEN_GRAPH, OPEN_GRAPH_IMAGE, SITE_NAME, TWITTER_IMAGE } from '@/lib/site-metadata';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// Each page's title, description and canonical URL, for search engines and
// shared links. In English; a public page also has a Japanese copy under /ja
// (lib/locale-path.ts, `locale: 'ja'`, its words in i18n/ja-pages.ts), and
// each names the other (hreflang, English the default). Other languages
// share the English URL. A page with only someone's own data on it is
// `index: false`. The share image stays the app's (app/opengraph-image.png,
// app/twitter-image.png), named here as a page's own openGraph and twitter
// drop the layout's.

export function pageMetadata({ title, description, path, index = true, locale = 'en' }: {
  title: string;
  description: string;
  /** The page's (English) path, without a query. */
  path: string;
  index?: boolean;
  /** 'ja' for the page's copy under /ja. */
  locale?: 'en' | 'ja';
}): Metadata {
  const translated = index && hasLocalePages(path);
  const url = locale === 'ja' ? localePath(path, 'ja') : path;
  return {
    title,
    description,
    alternates: translated
      ? { canonical: url, languages: { en: path, ja: localePath(path, 'ja'), 'x-default': path } }
      : { canonical: url },
    ...(index ? {} : { robots: { index: false, follow: true } }),
    openGraph: { ...OPEN_GRAPH, ...(locale === 'ja' ? { locale: 'ja_JP' } : {}), title, description, url, images: [OPEN_GRAPH_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [TWITTER_IMAGE] },
  };
}

/** A page with someone's own data (records, practice, account): not listed. */
export const privatePage = (title: string, path: string, description = PRIVATE_DESCRIPTION, locale: 'en' | 'ja' = 'en') =>
  pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path, index: false, locale });

const PRIVATE_DESCRIPTION = 'Speedcubing practice for the CFOP method: F2L, OLL and PLL algorithms, random cases and a solve timer.';

/** A solve's records (`detail`: one solve of them) under /ja (lib/locale-path.ts): not listed either. */
export const jaRecordsPage = (mode: SolveMode, detail: boolean) =>
  privatePage(`${SOLVE_MODE[mode].label} の${MESSAGES.ja['solve.records.title']}`, `${SOLVE_MODE[mode].href}/records${detail ? '/detail' : ''}`, JA_PRIVATE_DESCRIPTION, 'ja');
const PRACTICE_LINE = 'Practice recognition and execution with a timer or a smart cube.';

const en = MESSAGES.en;

interface CaseFacts {
  /** As the app calls it: "Ga Perm", "OLL 23", "F2L Case 20". */
  name: string;
  /** As a title calls it, the same in every language: "Ga Perm", "OLL 23", "F2L 20". */
  short: string;
  group: string;
  presets: PresetAlgorithm[];
}

function caseFacts(practice: Practice, caseId: string): CaseFacts | null {
  if (practice === 'pll') {
    const def = getPllDefinition(caseId as PllId);
    return def ? { name: def.name, short: def.name, group: 'PLL', presets: uniquePresets(PRESET_ALGORITHMS[def.id].map(splitAuf)) } : null;
  }
  if (practice === 'oll') {
    const def = getOLLDefinition(caseId as OLLId);
    return def ? { name: def.name, short: def.name, group: en[`oll.category.${def.category}`], presets: uniquePresets(OLL_PRESET_ALGORITHMS[def.id].map(splitAuf)) } : null;
  }
  const def = getF2LDefinition(caseId as F2LId);
  return def ? { name: `F2L Case ${def.number}`, short: `F2L ${def.number}`, group: en[`f2l.category.${def.category}`], presets: uniquePresets(F2L_PRESET_ALGORITHMS[def.id].map(splitF2LAuf)) } : null;
}

/** The case's name as the app calls it ("F2L Case 20"), for the private pages' titles. */
export const caseName = (practice: Practice, caseId: string) => caseFacts(practice, caseId)?.name ?? caseId;

// Titles are as short as they can be without losing searches, never say a
// word twice ("CFOP Trainer" is the site's name), and follow one pattern in
// every language: a list or a case is "<name> Algorithms", a stage's timer
// "<stage> Timer". The full solve's page is the exception (below).
const ALGORITHMS = { en: 'Algorithms', ja: 'アルゴリズム' } as const;
const TIMER = { en: 'Timer', ja: 'タイマー' } as const;

/**
 * A case's page: "Ga Perm Algorithms | CFOP Trainer", described by
 * its starred algorithm (a new list's: the first preset) and how many more.
 */
export function caseMetadata(practice: Practice, caseId: string, locale: 'en' | 'ja' = 'en'): Metadata {
  const facts = caseFacts(practice, caseId);
  if (!facts) return {};
  if (locale === 'ja') return jaCaseMetadata(practice, caseId, facts);
  const { name, short, group, presets } = facts;
  const title = `${short} ${ALGORITHMS.en} | ${SITE_NAME}`;
  const [first, ...rest] = presets;
  const more = rest.length === 0 ? '' : ` and ${rest.length} more algorithm${rest.length === 1 ? '' : 's'}`;
  const label = practice === 'pll' ? `${name} (PLL)` : `${name} (${group})`;
  const description = `${label}: ${prefixAuf(first.auf, first.rest)}${more}. ${PRACTICE_LINE}`;
  return pageMetadata({ title, description, path: `/${practice}/${encodeURIComponent(caseId)}` });
}

/**
 * A case's Japanese page: "T Perm アルゴリズム | CFOP Trainer", described
 * as the English one is.
 */
function jaCaseMetadata(practice: Practice, caseId: string, { short, presets }: CaseFacts): Metadata {
  const name = jaCaseName(practice, caseId) ?? caseId;
  const groupName = practice === 'pll' ? 'PLL' : jaCaseGroup(practice, caseId);
  const [first, ...rest] = presets;
  const more = rest.length === 0 ? '' : ` ほか ${rest.length} 個のアルゴリズム`;
  const description = `${name} (${groupName}): ${prefixAuf(first.auf, first.rest)}${more}。タイマーやスマートキューブで、認識と手の動きを練習できます。`;
  return pageMetadata({ title: `${short} ${ALGORITHMS.ja} | ${SITE_NAME}`, description, path: `/${practice}/${encodeURIComponent(caseId)}`, locale: 'ja' });
}

/** A list of every case: /pll, /oll, /f2l. */
const LIST_PAGE: Record<Practice, { description: string }> = {
  pll: {
    description: 'All 21 PLL algorithms, each case on a 3D cube. Practice random PLL cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
  },
  oll: {
    description: 'Practice OLL recognition and algorithms: random cases from all 57, timed with a timer or a smart cube, each shown on a 3D cube. Free in your browser.',
  },
  f2l: {
    description: 'All 41 F2L cases with their algorithms, each on a 3D cube. Practice random F2L cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
  },
};

export function listMetadata(practice: Practice, locale: 'en' | 'ja' = 'en'): Metadata {
  const { description } = (locale === 'ja' ? JA_LIST_PAGE : LIST_PAGE)[practice];
  return pageMetadata({ title: `${practice.toUpperCase()} ${ALGORITHMS[locale]} | ${SITE_NAME}`, description, path: `/${practice}`, locale });
}

// The full solve's page is the one named for the cube's timer: "Rubik's
// Cube" is how searchers say it (the site's own words otherwise say
// speedcubing, and the UI never names it).
const FULL_SOLVE_TITLE = { en: "Rubik's Cube Timer", ja: 'ルービックキューブ タイマー' } as const;
const SOLVE_PAGE: Record<SolveMode, { description: string }> = {
  cfop: {
    description: 'A free speedcubing timer for full CFOP solves: random-state scrambles, inspection, ao5 and ao12. As a smart cube timer, it splits each solve into cross, F2L pairs, OLL and PLL.',
  },
  cross: {
    description: 'Practice the CFOP cross from random-state scrambles with a timer, then see the shortest crosses for each scramble.',
  },
  f2l: {
    description: 'Practice the first two layers from a solved cross: random scrambles, a timer, and with a smart cube each pair timed beside its fewest moves.',
  },
  ll: {
    description: 'Practice the last layer, OLL, PLL and the last AUF, from random scrambles with a timer or a smart cube.',
  },
};

/** A kind of solve: /solve/cfop and the others. */
export function solveMetadata(mode: SolveMode, locale: 'en' | 'ja' = 'en'): Metadata {
  const { description } = (locale === 'ja' ? JA_SOLVE_PAGE : SOLVE_PAGE)[mode];
  const title = mode === 'cfop' ? FULL_SOLVE_TITLE[locale] : `${SOLVE_MODE[mode].word} ${TIMER[locale]}`;
  return pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path: SOLVE_MODE[mode].href, locale });
}
