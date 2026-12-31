'use client';

import Link from '@/components/LocaleLink';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@/hooks/useAppNavigation';
import { Suspense, useCallback, useEffect, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { getPllDefinition } from '@/data/pll-definitions';
import { useT } from '@/hooks/useT';
import { caseTimesPath, practicePageOf, practicePathOf, TIME_SEGMENT, TIMES_SEGMENT } from '@/lib/practice-pages';
import { SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';
import { decodePracticeLink } from '@/lib/practice-link';
import { getOpenedLink, getOpenedLinkServer, subscribeOpenedLink } from '@/lib/share-link/opened-link';
import { isSharedPage } from '@/lib/share-link/share-link';
import { decodeSolveLink, SOLVE_LINK_PARAM } from '@/lib/solve/solve-link';
import { solvePageOf, solveRecordsPath } from '@/lib/solve/solve-pages';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { OLL_IDS, type OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import { appPath } from '@/lib/locale-path';
import { isGoogleReturn } from '@/lib/google-return';
import { pageBefore } from '@/lib/page-motion';
import { caseSolvesIn, caseSolvesPath, statsCasesPath, statsFromIn, statsOrderIn, statsPageOf, statsPath, rangeIn } from '@/lib/stats-pages';
import { HEADER_ACTIONS_ID, headerSlotRef, STRIP_ACTIONS_ID, STRIP_PRIMARY_ID, TIMER_LEAVE_ATTR } from '@/lib/header-slots';
import type { SideStrip } from '@/lib/side-strip';
import { SideStripColumn, useSideStrip } from './SideStrip';
import { groupedIconButtonClass, iconButtonClass } from './ui';
import { HeaderLogo } from './HeaderLogo';
import { useCanGoForward } from '@/hooks/useCanGoForward';
import { useStatsMerged } from '@/hooks/useStatsMerged';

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
// only) or, on a short link (/s/<id>), from what its page has read (`opened`),
// with none for a link that cannot be read. `merged` (this branch's sample):
// Full Solve's records are under Stats, which has the card that leads there.
function pageFor(pathname: string, t: Translate, search: string, opened: string | null = null, merged = false): Page | null {
  const [first, id, under, below] = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const home = { href: '/', label: HOME };
  const practice = practicePageOf(pathname);
  if (practice?.session) {
    const label = practice.kind === 'random' ? t(RANDOM_TITLE[practice.practice]) : caseName(practice.practice, practice.caseId, t) ?? practice.caseId;
    return { title: label, up: { href: practicePathOf(practice), label, keepQuery: practice.kind === 'case' } };
  }
  const solve = solvePageOf(pathname);
  if (merged && solve?.kind === 'records' && solve.mode === 'cfop') return { title: SOLVE_MODE.cfop.label, up: { href: statsPath(), label: t('stats.title') } };
  if (solve?.kind === 'records') return { title: SOLVE_MODE[solve.mode].label, up: { href: SOLVE_MODE[solve.mode].href, label: SOLVE_MODE[solve.mode].label } };
  if (solve?.kind === 'record') {
    // Opened from the solves a case came up in (Stats), back leads there.
    const query = new URLSearchParams(search);
    const met = caseSolvesIn(query);
    const order = statsOrderIn(query);
    const up = met ? { href: caseSolvesPath(met), label: caseName(met.kind, met.id, t) ?? met.id }
      : order ? { href: statsPath(undefined, 'all', order), label: t('stats.title') } : { href: solveRecordsPath(solve.mode), label: t('solve.records.title') };
    return { title: SOLVE_MODE[solve.mode].label, up };
  }
  if (practice?.kind === 'random') {
    return { title: t(RANDOM_TITLE[practice.practice]), up: { href: `/${practice.practice}`, label: STAGES[practice.practice] } };
  }
  if (practice?.kind === 'case') {
    const name = caseName(practice.practice, practice.caseId, t);
    return name ? { title: name, up: { href: `/${practice.practice}/${encodeURIComponent(practice.caseId)}`, label: name } } : null;
  }
  if (isSharedPage(pathname)) {
    const data = id ? opened : new URLSearchParams(search).get(SOLVE_LINK_PARAM);
    const event = decodeSolveLink(data)?.event;
    if (event) return { title: SOLVE_MODE[event].label, up: home };
    // A practice attempt's link: its case's name.
    const attempt = decodePracticeLink(data);
    const name = attempt && caseName(attempt.practice, attempt.caseId, t);
    return name ? { title: name, up: home } : null;
  }
  if (first === 'privacy' || first === 'support') return { title: t(`${first}.title`), up: home };
  if (first === 'contact') return { title: t('contact.title'), up: home };
  if (first === 'licenses') return { title: t('licenses.title'), up: { href: '/support', label: t('support.title') } };
  // The developers' screens are opened from the admin console and lead back to it.
  if (first === 'console') return { title: t('console.title'), up: home };
  const adminConsole = { href: '/console', label: t('console.title') };
  if (first === 'dev-notes') return { title: t('devNotes.title'), up: adminConsole };
  if (first === 'inquiries') return { title: t('devInquiries.title'), up: adminConsole };
  // A day's report leads to the reports' list, a release to the releases' tab.
  if (first === 'reports' && id === 'release') return { title: t('reports.title'), up: { href: '/reports?tab=releases', label: t('reports.releases') } };
  if (first === 'reports') return { title: t('reports.title'), up: id ? { href: '/reports', label: t('reports.title') } : adminConsole };
  if (first === 'help-texts') return { title: t('helpTexts.title'), up: adminConsole };
  if (first === 'components') return { title: t('catalog.title'), up: adminConsole };
  if (first === 'cube-monitor') return { title: t('cubeMonitor.title'), up: adminConsole };
  // The drills (developer mode only for now) are opened from the top page.
  if (first === 'drills' && id === 'f2l-lookahead') return { title: t('drills.lookahead.title'), up: home };
  if (first === 'drills' && id === 'pll-2side') return { title: t('drills.twoSide.title'), up: home };
  if (first === 'drills' && id === 'auf') return { title: t('drills.auf.title'), up: home };
  if (first === 'drills' && id === 'alg-repeat') return { title: t('drills.reps.title'), up: home };
  if (first === 'drills' && id === 'f2l-slots') return { title: t('drills.slots.title'), up: home };
  if (first === 'drills' && id === 'cross-plan') return { title: t('drills.cross.title'), up: home };
  if (first === 'drills' && id === 'color-neutral') return { title: t('drills.neutral.title'), up: home };
  // Stats' cases of a kind, and the solves one came up in (its name in the query).
  const cases = statsPageOf(pathname);
  if (cases) {
    const query = new URLSearchParams(search);
    const stats = { href: statsPath(undefined, rangeIn(query)), label: t('stats.title') };
    if (cases.page === 'cases') return { title: STAGES[cases.kind], up: stats };
    const met = caseSolvesIn(query);
    const title = met ? caseName(met.kind, met.id, t) ?? met.id : STAGES[cases.kind];
    return { title, up: met?.fromCases ? { href: statsCasesPath(met.kind, met.range), label: STAGES[met.kind] } : stats };
  }
  if (first === 'stats') {
    // Opened from Full Solve or its records, back leads there.
    const from = statsFromIn(new URLSearchParams(search));
    const up = from === 'solve' ? { href: SOLVE_MODE.cfop.href, label: SOLVE_MODE.cfop.label } : from === 'records' && !merged ? { href: solveRecordsPath('cfop'), label: t('solve.records.title') } : home;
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

/** Whether the page just left, or the one a step back leads to (this page was come back to), is `href`'s. */
function isBehind(href: string): boolean {
  const target = normalize(href.split('?')[0]);
  if (previousPath === target) return true;
  const before = pageBefore();
  return before !== undefined && normalize(appPath(new URL(before).pathname)) === target;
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
    if (!isBehind(href)) return;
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
    if (isBehind(href)) router.back();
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

/** Pages that are the top page: `/account` shows it with the account dialog, and Google's return goes on to that. */
const isHome = (pathname: string) => ['/', '/account'].includes(normalize(pathname)) || isGoogleReturn(pathname);

/** The back button: up to the page one level up (the top page where that is the top). */
function BackLink({ pathname, search, className }: { pathname: string; search: string; className: string }) {
  const { t } = useT();
  const page = pageFor(pathname, t, search, null, useStatsMerged());
  // The query is known in the browser only.
  const upHref = page ? `${page.up.href}${page.up.keepQuery ? search : ''}` : '/';
  const back = useUpLink(upHref);
  const label = t('nav.backTo', { page: page?.up.label ?? HOME });
  return (
    <Link href={upHref} onClick={back} data-nav="back" aria-label={label} title={label} {...{ [TIMER_LEAVE_ATTR]: '' }} className={className}>
      <BackIcon />
    </Link>
  );
}

/** The page's title, cut short (…) rather than pushing the page's icons off the row. */
function PageTitle({ pathname, search }: { pathname: string; search: string }) {
  const { t } = useT();
  const opened = useSyncExternalStore(subscribeOpenedLink, getOpenedLink, getOpenedLinkServer);
  const page = pageFor(pathname, t, search, opened);
  return page && <span className="min-w-0 truncate text-lead font-semibold tracking-tight">{page.title}</span>;
}

// The header's left side: a back button to the page one level up and the
// page's title beside it. Pressed while timing, back leaves the attempt
// unrecorded: the screen goes and its timer with it. With a side strip the
// back button is down the strip instead (SideStripNav).
function HeaderTitle({ pathname, search, strip }: { pathname: string; search: string; strip: boolean }) {
  return (
    <div data-ui="HeaderTitle" className="flex min-w-0 shrink items-center gap-pair">
      {!strip && <BackLink pathname={pathname} search={search} className={`${iconButtonClass()} -ml-1.5`} />}
      <PageTitle pathname={pathname} search={search} />
    </div>
  );
}

/** The query is known in the browser only, and followed as it changes (a client-side move to /stats?from=records): prerendered without it. */
function WithSearch({ render }: { render: (search: string) => ReactNode }) {
  return <Suspense fallback={render('')}><Searched render={render} /></Suspense>;
}
function Searched({ render }: { render: (search: string) => ReactNode }) {
  const search = useSearchParams().toString();
  return render(search ? `?${search}` : '');
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" className="size-5">
      <path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11h14V9" /><path d="M10 20v-6h4v6" />
    </svg>
  );
}

function ForwardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" className="size-6">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

/** Forward through the web view's history, as a browser's; kept in place, disabled, with nothing ahead. */
function ForwardButton() {
  const { t } = useT();
  const router = useRouter();
  const can = useCanGoForward();
  const label = t('nav.forward');
  return (
    <button type="button" onClick={() => router.forward()} disabled={!can} aria-label={label} title={label} className={groupedIconButtonClass()}>
      <ForwardIcon />
    </button>
  );
}

// iPhone Duo's side strip (SideStrip.tsx), on every page but the top page:
// home (the name's part in the header: it leads there), back (the header's,
// up to the page one level up) and forward, in one group in the middle;
// the page's own header icons in a group at the foot, then the screen's
// primary button (StripPortal).
function SideStripNav({ strip, pathname }: { strip: SideStrip; pathname: string }) {
  const nav = (
    <>
      <Link href="/" data-nav="back" aria-label={HOME} title={HOME} className={groupedIconButtonClass()}>
        <HomeIcon />
      </Link>
      <WithSearch render={(search) => <BackLink pathname={pathname} search={search} className={groupedIconButtonClass()} />} />
      <ForwardButton />
    </>
  );
  return <SideStripColumn strip={strip} nav={nav} slotRef={headerSlotRef[STRIP_ACTIONS_ID]} primaryRef={headerSlotRef[STRIP_PRIMARY_ID]} />;
}

// The app's header, on every page but the top page: back and the page's
// title, then what the page adds (a list page's Random). It stays while
// timing; only the page's additions step aside then (globals.css). The top page has none, only a strip as
// tall as the safe area (a phone's notch) that keeps the page from
// scrolling under the status bar. With iPhone Duo's side strip, the icons
// go down the strip, and what is left (the title, its (i), the page's
// words such as Random) is a line over the page in its colour, no bar.
// Without the strip, the app's logo sits in the middle where it fits (HeaderLogo).
export function AppHeader() {
  const pathname = usePathname() ?? '/';
  const strip = useSideStrip();
  useEffect(() => { track(pathname); }, [pathname]);
  if (isHome(pathname)) {
    return <div data-ui="AppHeaderTop" aria-hidden className="sticky top-0 z-10 h-[env(safe-area-inset-top)] bg-zinc-50 dark:bg-zinc-950" />;
  }
  const nav = strip && <SideStripNav strip={strip} pathname={pathname} />;
  const title = <WithSearch render={(search) => <HeaderTitle pathname={pathname} search={search} strip={!!strip} />} />;
  const slots = <div id={HEADER_ACTIONS_ID} ref={headerSlotRef[HEADER_ACTIONS_ID]} className="flex flex-1 items-center gap-item" />;
  if (strip) {
    return (
      <>
        <header data-ui="AppHeader" className="pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] bg-zinc-50 dark:bg-zinc-950 sticky top-0 z-10">
          <div className="mx-auto max-w-6xl px-area pt-item flex min-h-[var(--app-header)] items-center gap-item">
            {title}
            {slots}
          </div>
        </header>
        {nav}
      </>
    );
  }
  // Opaque, no backdrop-filter: Safari 26+ samples the sticky header's colour for its top edge and may otherwise lay a blur over it that eats taps. The colour is the old 80% tint over the page.
  return (
    <header data-ui="AppHeader" className="pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] border-b border-zinc-200 dark:border-zinc-800 bg-[color-mix(in_srgb,var(--color-white)_80%,var(--color-zinc-50))] dark:bg-[color-mix(in_srgb,var(--color-zinc-900)_80%,var(--color-zinc-950))] sticky top-0 z-10">
      <div className="relative mx-auto max-w-6xl px-part sm:px-area py-part flex min-h-[3.75rem] items-center gap-item">
        {title}
        {slots}
        <HeaderLogo />
      </div>
    </header>
  );
}
