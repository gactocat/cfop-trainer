import { de } from '@/i18n/page-words.de';
import { es } from '@/i18n/page-words.es';
import { fr } from '@/i18n/page-words.fr';
import { ja } from '@/i18n/page-words.ja';
import { th } from '@/i18n/page-words.th';
import { vi } from '@/i18n/page-words.vi';
import { zhHans } from '@/i18n/page-words.zh-hans';
import { zhHant } from '@/i18n/page-words.zh-hant';
import type { PathLocale } from '@/i18n/path-locales';
import type { SolveMode } from '@/lib/solve/solve-modes';
import type { Practice } from '@/types/practice';

// The titles and descriptions of each language's pages, for search results
// (lib/page-metadata.ts). Read on the server only: nothing in the browser
// imports them, so nobody downloads them.
//
// One title pattern in every language: a list or a case is "<name>
// Algorithms", a stage's timer "<stage> Timer", followed by " | CFOP Trainer"
// alone. As short as it can be without losing searches, no word twice
// ("CFOP Trainer" is the site's name). For a trial until about 2027-01-08 the
// English PLL list alone is "PLL Trainer & Algorithms" (listMetadata in
// lib/page-metadata.ts). The full solve's page is the other
// exception, named for the cube's timer: "Rubik's Cube" is how searchers say
// it. That name is allowed in titles and descriptions only, and once in the
// French and Thai lists' intros (`list.intro.*`), as their searches put it beside
// PLL and OLL: on the website only, the iOS app's build leaves it out. The rest of
// the UI never names the cube. PLL, OLL, F2L, Cross and the cases' names stay
// as they are.

/** The languages a page is prerendered in. */
export type PageLocale = 'en' | PathLocale;

export interface PageWords {
  /** Open Graph's name for the language. */
  ogLocale: string;
  /** "T Perm Algorithms". */
  algorithms: (name: string) => string;
  /** "Cross Timer". */
  timer: (stage: string) => string;
  /** "Rubik's Cube Timer". */
  fullSolve: string;
  home: string;
  list: Record<Practice, string>;
  solve: Record<SolveMode, string>;
  /** A case: its name and group, its algorithm and how many more it has (0 for none). */
  case: (label: string, algorithm: string, more: number) => string;
  privacy: { title: string; description: string };
  support: { title: string; description: string };
  deleteAccount: { title: string; description: string };
  /** A solve's records, unlisted: "Full Solve Records". */
  records: (solve: string) => string;
  /** A page with someone's own data, unlisted. */
  ownData: string;
}

const en: PageWords = {
  ogLocale: 'en_US',
  algorithms: (name) => `${name} Algorithms`,
  timer: (stage) => `${stage} Timer`,
  fullSolve: "Rubik's Cube Timer",
  home: "Practice the CFOP method on the Rubik's Cube for free: every F2L, OLL and PLL algorithm, random case drills, and a speedcubing timer that splits Cross, F2L, OLL and PLL.",
  list: {
    pll: 'All 21 PLL algorithms, each case on a 3D cube. Practice random PLL cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
    oll: 'Practice OLL recognition and algorithms: random cases from all 57, timed with a timer or a smart cube, each shown on a 3D cube. Free in your browser.',
    f2l: 'All 41 F2L cases with their algorithms, each on a 3D cube. Practice random F2L cases to train recognition, time them with a timer or a smart cube, and star the algorithm you use.',
  },
  solve: {
    cfop: 'A free speedcubing timer for full CFOP solves: random-state scrambles, inspection, ao5 and ao12. As a smart cube timer, it splits each solve into cross, F2L pairs, OLL and PLL.',
    cross: 'Practice the CFOP cross from random-state scrambles with a timer, then see the shortest crosses for each scramble.',
    f2l: 'Practice the first two layers from a solved cross: random scrambles, a timer, and with a smart cube each pair timed beside its fewest moves.',
    ll: 'Practice the last layer, OLL, PLL and the last AUF, from random scrambles with a timer or a smart cube.',
  },
  case: (label, algorithm, more) => `${label}: ${algorithm}${more === 0 ? '' : ` and ${more} more algorithm${more === 1 ? '' : 's'}`}. Practice recognition and execution with a timer or a smart cube.`,
  privacy: { title: 'Privacy Policy', description: 'What CFOP Trainer keeps on your device and in an account, what it measures, and how to delete it.' },
  support: { title: 'Support', description: 'Help with CFOP Trainer: questions, problems and requests, and how to reach the developer.' },
  deleteAccount: { title: 'Delete Your Account', description: 'How to delete a CFOP Trainer account in the app or on the website, what is deleted with it, and what stays for how long.' },
  records: (solve) => `${solve} Records`,
  ownData: 'Speedcubing practice for the CFOP method: F2L, OLL and PLL algorithms, random cases and a solve timer.',
};

export const PAGE_WORDS: Record<PageLocale, PageWords> = { en, de, es, fr, vi, th, ja, 'zh-Hans': zhHans, 'zh-Hant': zhHant };
