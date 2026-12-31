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
import { PAGE_WORDS, type PageLocale } from '@/i18n/page-words';
import { PATH_LOCALES } from '@/i18n/path-locales';
import { hasLocalePages, localePath } from '@/lib/locale-path';
import { APP_STORE_ID, OPEN_GRAPH, OPEN_GRAPH_IMAGE, SITE_NAME, TWITTER_IMAGE } from '@/lib/site-metadata';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// Each page's title, description and canonical URL, for search engines and
// shared links, in its language: English, or one with pages of its own
// (lib/locale-path.ts), the words in i18n/page-words.ts. A public page's
// copies all name each other (hreflang, English the default); one
// without pages of its own would share the English URL. A page with only someone's own data on it is
// `index: false`. The share image stays the app's (app/opengraph-image.png,
// app/twitter-image.png), named here as a page's own openGraph and twitter
// drop the layout's.

/**
 * Safari's own banner for the iOS app on iPhone and iPad
 * (docs/app-store/website.md): on the top page, the lists and the cases, never
 * where something is timed or read, as it takes some 80 px of the window. Not
 * in the app itself.
 */
const APP_BANNER: Metadata = process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? {} : { itunes: { appId: APP_STORE_ID } };

export function pageMetadata({ title, description, path, index = true, appBanner = false, locale = 'en' }: {
  title: string;
  description: string;
  /** The page's (English) path, without a query. */
  path: string;
  index?: boolean;
  /** Safari offers the iOS app on it. */
  appBanner?: boolean;
  /** The language of the page's copy. */
  locale?: PageLocale;
}): Metadata {
  const translated = index && hasLocalePages(path);
  const url = localePath(path, locale);
  return {
    title,
    description,
    ...(appBanner ? APP_BANNER : {}),
    alternates: translated
      ? { canonical: url, languages: { en: path, ...Object.fromEntries(PATH_LOCALES.map((copy) => [copy, localePath(path, copy)])), 'x-default': path } }
      : { canonical: url },
    ...(index ? {} : { robots: { index: false, follow: true } }),
    openGraph: { ...OPEN_GRAPH, locale: PAGE_WORDS[locale].ogLocale, title, description, url, images: [OPEN_GRAPH_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [TWITTER_IMAGE] },
  };
}

/** A page with someone's own data (records, practice, account): not listed. */
export const privatePage = (title: string, path: string, locale: PageLocale = 'en') =>
  pageMetadata({ title: `${title} | ${SITE_NAME}`, description: PAGE_WORDS[locale].ownData, path, index: false, locale });

/**
 * /account, also after Google's return: the top page with the account dialog
 * over it. Its name is the top page's (the same in every language), as its
 * address becomes that once the dialog has closed (components/AppDialogs.tsx).
 */
export const accountMetadata = () =>
  pageMetadata({ title: SITE_NAME, description: PAGE_WORDS.en.ownData, path: '/account', index: false });

/** A solve's records (`detail`: one solve of them) in a language with pages of its own: not listed either. */
export const recordsMetadata = (mode: SolveMode, detail: boolean, locale: PageLocale) =>
  privatePage(PAGE_WORDS[locale].records(SOLVE_MODE[mode].label), `${SOLVE_MODE[mode].href}/records${detail ? '/detail' : ''}`, locale);

/** Stats, also as Full Solve opens it (/solve/cfop/stats): one page, whose address is /stats. */
export const statsMetadata = (locale: PageLocale = 'en') => privatePage(MESSAGES[locale]['stats.title'], '/stats', locale);

/** The top page. */
export const homeMetadata = (locale: PageLocale = 'en') =>
  pageMetadata({ title: SITE_NAME, description: PAGE_WORDS[locale].home, path: '/', appBanner: true, locale });

/** The privacy policy and Support. */
export function publicMetadata(kind: 'privacy' | 'support', locale: PageLocale = 'en'): Metadata {
  const { title, description } = PAGE_WORDS[locale][kind];
  return pageMetadata({ title: `${title} | ${SITE_NAME}`, description, path: `/${kind}`, locale });
}

interface CaseFacts {
  /** As the app calls it: "Ga Perm", "OLL 23", "F2L Case 20". */
  name: string;
  /** As a title calls it, the same in every language: "Ga Perm", "OLL 23", "F2L 20". */
  short: string;
  /** Its group as the lists head it, in the page's language: "Cross / OCLL"; PLL's is "PLL". */
  group: string;
  presets: PresetAlgorithm[];
}

function caseFacts(practice: Practice, caseId: string, locale: PageLocale): CaseFacts | null {
  const messages = MESSAGES[locale];
  if (practice === 'pll') {
    const def = getPllDefinition(caseId as PllId);
    return def ? { name: def.name, short: def.name, group: 'PLL', presets: uniquePresets(PRESET_ALGORITHMS[def.id].map(splitAuf)) } : null;
  }
  if (practice === 'oll') {
    const def = getOLLDefinition(caseId as OLLId);
    return def ? { name: def.name, short: def.name, group: messages[`oll.category.${def.category}`], presets: uniquePresets(OLL_PRESET_ALGORITHMS[def.id].map(splitAuf)) } : null;
  }
  const def = getF2LDefinition(caseId as F2LId);
  return def ? { name: `F2L Case ${def.number}`, short: `F2L ${def.number}`, group: messages[`f2l.category.${def.category}`], presets: uniquePresets(F2L_PRESET_ALGORITHMS[def.id].map(splitF2LAuf)) } : null;
}

/** The case's name as the app calls it ("F2L Case 20"), for the private pages' titles. */
export const caseName = (practice: Practice, caseId: string) => caseFacts(practice, caseId, 'en')?.name ?? caseId;

/**
 * A case's page: "Ga Perm Algorithms | CFOP Trainer", described by
 * its starred algorithm (a new list's: the first preset) and how many more.
 */
export function caseMetadata(practice: Practice, caseId: string, locale: PageLocale = 'en'): Metadata {
  const facts = caseFacts(practice, caseId, locale);
  if (!facts) return {};
  const { name, short, group, presets } = facts;
  const words = PAGE_WORDS[locale];
  const [first, ...rest] = presets;
  const label = `${locale === 'en' ? name : short} (${group})`;
  return pageMetadata({
    title: `${words.algorithms(short)} | ${SITE_NAME}`,
    description: words.case(label, prefixAuf(first.auf, first.rest), rest.length),
    path: `/${practice}/${encodeURIComponent(caseId)}`,
    appBanner: true,
    locale,
  });
}

/** A list of every case: /pll, /oll, /f2l. */
export function listMetadata(practice: Practice, locale: PageLocale = 'en'): Metadata {
  const words = PAGE_WORDS[locale];
  // A trial from 2026-12-29, to be judged about 2027-01-08, after which the
  // three lists are alike again: does the English PLL list's title of before
  // 2026-12-22 bring back the searches for "pll trainer"? OLL and F2L are what
  // it is compared with.
  const title = practice === 'pll' && locale === 'en' ? 'PLL Trainer & Algorithms' : words.algorithms(practice.toUpperCase());
  return pageMetadata({ title: `${title} | ${SITE_NAME}`, description: words.list[practice], path: `/${practice}`, appBanner: true, locale });
}

/** A kind of solve: /solve/cfop and the others. */
export function solveMetadata(mode: SolveMode, locale: PageLocale = 'en'): Metadata {
  const words = PAGE_WORDS[locale];
  const title = mode === 'cfop' ? words.fullSolve : words.timer(SOLVE_MODE[mode].word);
  return pageMetadata({ title: `${title} | ${SITE_NAME}`, description: words.solve[mode], path: SOLVE_MODE[mode].href, locale });
}
