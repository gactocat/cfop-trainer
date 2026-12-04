'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, type MouseEvent } from 'react';
import { getPllDefinition } from '@/data/pll-definitions';
import { useT } from '@/hooks/useT';
import { useMounted } from '@/hooks/useMounted';
import { practicePageOf, practicePathOf, TIMES_SEGMENT } from '@/lib/practice-pages';
import { SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';
import { decodePracticeLink } from '@/lib/practice-link';
import { decodeSolveLink, SOLVE_LINK_PARAM, SOLVE_LINK_PATH } from '@/lib/solve/solve-link';
import { solvePageOf, solveRecordsPath } from '@/lib/solve/solve-pages';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { OLL_IDS, type OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import { BrandStack } from './BrandName';
import { iconButtonClass, TOUCH_AFTER_GAP, TOUCH_TARGET_Y } from './ui';

const STAGES = { f2l: 'F2L', oll: 'OLL', pll: 'PLL' } as const;
const RANDOM_TITLE = { f2l: 'trainer.f2lTitle', oll: 'trainer.ollTitle', pll: 'trainer.pllTitle' } as const;
/** Solves from a scramble, under /solve: each kind's label (CFOP, Cross, F2L, LL). */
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
// lead to their list, a case's times to the case, a case's practice to the case, a practice's session
// to the practice, a solve's records to the solve and one solve of them to
// the records, everything else to the top page. A page under a practice or
// a solve (its session, its records, one solve of them) has no title of its
// own: it keeps the title of the page it is under. Null on the top page
// itself (and on /account, which shows it). A shared solve's page (/s) is
// titled by its kind, read from the query (`search`, known in the browser
// only), with none for a link that cannot be read.
function pageFor(pathname: string, t: Translate, search: string): Page | null {
  const [first, id, under] = pathname.split('/').filter(Boolean).map(decodeURIComponent);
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
  if (first === 'solve') return id && id in SOLVES ? { title: SOLVES[id], up: home } : null;
  if (!isStage(first)) return null;
  const name = id ? caseName(first, id, t) : undefined;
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

// The header's left side, on every page: the app's logo (the icon and its
// name on two lines), which leads to the top page, and the page's title to
// its right (none on the top page). Where the page one level up is not the
// top page (a case, a practice, a solve's records), a back button to it
// comes first; elsewhere the logo is the way back. The title is cut short
// (…) rather than pushing the page's icons off the row.
export function HeaderTitle() {
  const { t } = useT();
  const pathname = usePathname() ?? '/';
  useEffect(() => { track(pathname); }, [pathname]);
  const mounted = useMounted();
  const page = pageFor(pathname, t, mounted ? window.location.search : '');
  // The query is known in the browser only.
  const upHref = page ? `${page.up.href}${page.up.keepQuery && mounted ? window.location.search : ''}` : '/';
  const back = useUpLink(upHref);
  const home = useUpLink('/');
  const upIsHome = !page || page.up.href === '/';
  const label = page && t('nav.backTo', { page: page.up.label });

  return (
    <div data-ui="HeaderTitle" className="flex min-w-0 shrink items-center gap-1">
      {!upIsHome && label && (
        <Link href={upHref} onClick={back} aria-label={label} title={label}
          className={`${iconButtonClass()} ${TOUCH_AFTER_GAP} -ml-1.5`}>
          <BackIcon />
        </Link>
      )}
      <Link data-ui="HeaderTitle.logo" href="/" onClick={home} aria-current={page ? undefined : 'page'}
        className={`${TOUCH_TARGET_Y} flex shrink-0 items-center gap-1.5 rounded-md [--h:26px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:gap-2 sm:[--h:30px]`}>
        <Image src="/logo.svg" alt="" width={29} height={28} className="h-[var(--h)] w-auto shrink-0" />
        <BrandStack label={HOME} />
      </Link>
      {page && (
        <>
          <span aria-hidden className="mx-2 h-6 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700" />
          <span className="min-w-0 truncate text-base font-semibold tracking-tight sm:text-lg">{page.title}</span>
        </>
      )}
    </div>
  );
}
