'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, type MouseEvent } from 'react';
import { getPllDefinition } from '@/data/pll-definitions';
import { useT } from '@/hooks/useT';
import { caseTimesPath, practicePageOf, practicePathOf, TIME_SEGMENT, TIMES_SEGMENT } from '@/lib/practice-pages';
import { isSolveMode, SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';
import { decodePracticeLink } from '@/lib/practice-link';
import { decodeSolveLink, SOLVE_LINK_PARAM, SOLVE_LINK_PATH } from '@/lib/solve/solve-link';
import { solvePageOf, solveRecordsPath } from '@/lib/solve/solve-pages';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { OLL_IDS, type OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import { STATS_FROM_PARAM, STATS_MODE_PARAM } from '@/lib/stats-pages';
import { HEADER_ACTIONS_ID, HEADER_TOOLBAR_ID, headerSlotRef, TIMER_LEAVE_ATTR } from '@/lib/header-slots';
import { iconButtonClass } from './ui';

const STAGES = { f2l: 'F2L', oll: 'OLL', pll: 'PLL' } as const;
const RANDOM_TITLE = { f2l: 'trainer.f2lTitle', oll: 'trainer.ollTitle', pll: 'trainer.pllTitle' } as const;
/** Solves from a scramble, under /solve: each kind's label (Full Solve, Cross Solve, F2L Solve, LL Solve). */
const SOLVES: Record<string, string> = Object.fromEntries(SOLVE_MODES.map((mode) => [SOLVE_MODE[mode].slug, SOLVE_MODE[mode].label]));
type Stage = keyof typeof STAGES;
const isStage = (segment: string | undefined): segment is Stage => !!segment && segment in STAGES;

const HOME = 'CFOP Trainer';
type Translate = ReturnType<typeof useT>['t'];
/** `keepQuery`: the page up is named by the same query (a case practice's algorithm). */
type Page = { title: string; up: { href: string; label: string; keepQuery?: boolean } };

function caseName(stage: Stage, id: string, t: Translate): string | undefined {
  if (stage === 'pll') return getPllDefinition(id as PllId)?.name;
  // OLL-21 and F2L-17 carry their number.
  const number = id.slice(4);
  if (stage === 'oll') return OLL_IDS.includes(id as OLLId) ? `OLL ${number}` : undefined;
  return F2L_IDS.includes(id as F2LId) ? t('common.f2lCase', { number }) : undefined;
}

// The page's title and the page one level up: a case and random practice
// lead to their list, a case's times to the case and one of them to the times, a case's practice to the case, a practice's session
// to the practice, a solve's records to the solve and one solve of them to
// the records, everything else to the top page. A page under a practice or
// a solve (its session, its records, one solve of them) has no title of its
// own: it keeps the title of the page it is under. Null where no page is
// known (back then leads to the top page). A shared solve's page (/s) is
// titled by its kind, read from the query (`search`, known in the browser
// only), with none for a link that cannot be read.
function pageFor(pathname: string, t: Translate, search: string): Page | null {
  const [first, id, under, below] = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const home = { href: '/', label: HOME };
  const practice = practicePageOf(pathname);
  if (practice?.session) {
    const label = practice.kind === 'random' ? t(RANDOM_TITLE[practice.practice]) : caseName(practice.practice, practice.caseId, t) ?? practice.caseId;
    return { title: label, up: { href: practicePathOf(practice), label, keepQuery: practice.kind === 'case' } };
  }
  const solve = solvePageOf(pathname);
  if (solve?.kind === 'records') return { title: SOLVE_MODE[solve.mode].label, up: { href: SOLVE_MODE[solve.mode].href, label: SOLVE_MODE[solve.mode].label } };
  if (solve?.kind === 'record') return { title: SOLVE_MODE[solve.mode].label, up: { href: solveRecordsPath(solve.mode), label: t('solve.records.title') } };
  if (practice?.kind === 'random') {
    return { title: t(RANDOM_TITLE[practice.practice]), up: { href: `/${practice.practice}`, label: STAGES[practice.practice] } };
  }
  if (practice?.kind === 'case') {
    const name = caseName(practice.practice, practice.caseId, t);
    return name ? { title: name, up: { href: `/${practice.practice}/${encodeURIComponent(practice.caseId)}`, label: name } } : null;
  }
  if (`/${first}` === SOLVE_LINK_PATH && !id) {
    const data = new URLSearchParams(search).get(SOLVE_LINK_PARAM);
    const event = decodeSolveLink(data)?.event;
    if (event) return { title: SOLVE_MODE[event].label, up: home };
    // A practice attempt's link: its case's name.
    const attempt = decodePracticeLink(data);
    const name = attempt && caseName(attempt.practice, attempt.caseId, t);
    return name ? { title: name, up: home } : null;
  }
  if (first === 'privacy' || first === 'support') return { title: t(`${first}.title`), up: home };
  if (first === 'dev-notes') return { title: t('devNotes.title'), up: home };
  if (first === 'help-texts') return { title: t('helpTexts.title'), up: home };
  if (first === 'cube-monitor') return { title: t('cubeMonitor.title'), up: home };
  if (first === 'stats') {
    // Opened from a kind's records, back leads there.
    const query = new URLSearchParams(search);
    const mode = query.get(STATS_MODE_PARAM);
    const up = query.get(STATS_FROM_PARAM) === 'records' && isSolveMode(mode) ? { href: solveRecordsPath(mode), label: t('solve.records.title') } : home;
    return { title: t('stats.title'), up };
  }
  if (first === 'solve') return id && id in SOLVES ? { title: SOLVES[id], up: home } : null;
  if (!isStage(first)) return null;
  const name = id ? caseName(first, id, t) : undefined;
  if (name && under === TIMES_SEGMENT && below === TIME_SEGMENT) return { title: name, up: { href: caseTimesPath(first, id), label: t('detail.times') } };
  if (name && under === TIMES_SEGMENT) return { title: name, up: { href: `/${first}/${encodeURIComponent(id)}`, label: name } };
  return name
    ? { title: name, up: { href: `/${first}`, label: STAGES[first] } }
    : { title: STAGES[first], up: home };
}

// The app's static export for iOS adds a trailing slash.
const normalize = (path: string) => path.replace(/\/+$/, '') || '/';

// The page shown before this one in this tab, kept so that going up to the
// page just left can be a step back in history instead: the browser then
// restores where that page was scrolled to, down a long list for example.
let previousPath: string | null = null;
let currentPath: string | null = null;
function track(pathname: string) {
  const path = normalize(pathname);
  if (path === currentPath) return;
  previousPath = currentPath;
  currentPath = path;
}

/**
 * A link up to `href` that steps back in history instead when the page
 * just left is that one, so it comes back as it was left (scrolled down a
 * long list, for example): the link's onClick.
 */
export function useUpLink(href: string) {
  const router = useRouter();
  return useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (previousPath !== normalize(href.split('?')[0])) return;
    event.preventDefault();
    router.back();
  }, [href, router]);
}

/**
 * Goes up to `href` from code (after something on the page is gone): a
 * step back in history when the page just left is that one, as the up link
 * does, else in place of this page, so going back does not return to it.
 */
export function useGoUp(href: string) {
  const router = useRouter();
  return useCallback(() => {
    if (previousPath === normalize(href.split('?')[0])) router.back();
    else router.replace(href);
  }, [href, router]);
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" className="size-6">
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

/** Pages that are the top page: `/account` shows it with the account dialog. */
const isHome = (pathname: string) => ['/', '/account'].includes(normalize(pathname));

// The header's left side: a back button to the page one level up (the top
// page where that is the top) and the page's title beside it, cut short (…)
// rather than pushing the page's icons off the row. Pressed while timing,
// it leaves the attempt unrecorded: the screen goes and its timer with it.
function HeaderTitle({ pathname, search }: { pathname: string; search: string }) {
  const { t } = useT();
  const page = pageFor(pathname, t, search);
  // The query is known in the browser only.
  const upHref = page ? `${page.up.href}${page.up.keepQuery ? search : ''}` : '/';
  const back = useUpLink(upHref);
  const label = t('nav.backTo', { page: page?.up.label ?? HOME });

  return (
    <div data-ui="HeaderTitle" className="flex min-w-0 shrink items-center gap-1">
      <Link href={upHref} onClick={back} aria-label={label} title={label} {...{ [TIMER_LEAVE_ATTR]: '' }}
        className={`${iconButtonClass()} -ml-1.5`}>
        <BackIcon />
      </Link>
      {page && <span className="min-w-0 truncate text-base font-semibold tracking-tight sm:text-lg">{page.title}</span>}
    </div>
  );
}

/** The title read with the page's query, followed as it changes (a client-side move to /stats?mode=f2l&from=records). */
function SearchedTitle({ pathname }: { pathname: string }) {
  const search = useSearchParams().toString();
  return <HeaderTitle pathname={pathname} search={search ? `?${search}` : ''} />;
}

// The app's header, on every page but the top page: back and the page's
// title, then what the page adds (a list page's Select and Random, and its
// selection tools below). It stays while timing; only the page's additions
// step aside then (globals.css). The top page has none, only a strip as
// tall as the safe area (a phone's notch) that keeps the page from
// scrolling under the status bar.
export function AppHeader() {
  const pathname = usePathname() ?? '/';
  useEffect(() => { track(pathname); }, [pathname]);
  if (isHome(pathname)) {
    return <div aria-hidden className="sticky top-0 z-10 h-[env(safe-area-inset-top)] bg-zinc-50 dark:bg-zinc-950" />;
  }
  // Opaque, no backdrop-filter: Safari 26+ samples the sticky header's colour for its top edge and may otherwise lay a blur over it that eats taps. The colour is the old 80% tint over the page.
  return (
    <header data-ui="AppHeader" className="pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] border-b border-zinc-200 dark:border-zinc-800 bg-[color-mix(in_srgb,var(--color-white)_80%,var(--color-zinc-50))] dark:bg-[color-mix(in_srgb,var(--color-zinc-900)_80%,var(--color-zinc-950))] sticky top-0 z-10">
      <div className="mx-auto max-w-6xl px-3 sm:px-4 py-3 flex min-h-[3.75rem] items-center gap-2">
        {/* The query is known in the browser only: prerendered without it. */}
        <Suspense fallback={<HeaderTitle pathname={pathname} search="" />}>
          <SearchedTitle pathname={pathname} />
        </Suspense>
        <div id={HEADER_ACTIONS_ID} ref={headerSlotRef[HEADER_ACTIONS_ID]} className="flex flex-1 items-center gap-2" />
      </div>
      <div id={HEADER_TOOLBAR_ID} ref={headerSlotRef[HEADER_TOOLBAR_ID]} />
    </header>
  );
}
