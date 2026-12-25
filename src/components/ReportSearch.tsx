'use client';

import { useT } from '@/hooks/useT';
import type { SearchTargets, SearchTerm } from '@/lib/reports/report-content';
import { ACCENT_BG, Change, useFigure, useShortDate } from './ReportCharts';
import { CARD, Icon, Panel } from './ui';

// A day's target search words (docs/reports.md, `search_targets`): a row of
// one card per language, with a segment per word (filled once it is shown in
// a search), the words shown with their position, impressions and change,
// and those not shown yet together on one quiet line. A report without them
// shows nothing here.

const MUTED = 'text-zinc-500 dark:text-zinc-400';
const SEARCH_ICON = <Icon><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></Icon>;

const isShown = (term: SearchTerm) => term.impressions > 0;

/**
 * A position as the share of its bar: full at 1, half at 10 (the first
 * page's end), empty at 100. Its log, as a place near the top is worth more
 * than one further down.
 */
const reach = (position: number) => Math.min(1, Math.max(0, 1 - Math.log10(Math.max(1, position)) / 2));

/** On a phone the word takes a line, and its bar and figures the next. */
const ROW = 'grid grid-cols-[minmax(0,1fr)_4rem_4.5rem_6rem] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1fr)_5rem_4rem_4.5rem_6.5rem] sm:gap-x-3 lg:grid-cols-[minmax(0,1fr)_12rem_4.5rem_5.5rem_7rem] lg:gap-x-5';
/** A language and its words, side by side where the page is wide. */
const GROUP = 'lg:grid lg:grid-cols-[8rem_minmax(0,1fr)] lg:gap-x-5';

function PositionBar({ position }: { position: number | null }) {
  return (
    <span aria-hidden className="relative block h-2.5">
      <span className="absolute inset-0 overflow-hidden rounded-full bg-zinc-200/70 dark:bg-zinc-800">
        {position !== null && <span className={`block h-full rounded-full ${ACCENT_BG}`} style={{ width: `${Math.max(3, reach(position) * 100)}%` }} />}
      </span>
      <span className="absolute -inset-y-0.5 left-1/2 w-px bg-zinc-400 dark:bg-zinc-500" />
    </span>
  );
}

/** A position with its words around it smaller, as a figure's unit is ("8.5 位", "#8.5"). */
function Position({ position }: { position: number | null }) {
  const { t } = useT();
  const figure = useFigure();
  if (position === null) return <>–</>;
  const [before, after] = t('reports.search.position', { value: '|' }).split('|');
  const small = `whitespace-pre font-sans text-[11px] font-normal ${MUTED}`;
  return <>{before && <span className={small}>{before}</span>}{figure(position)}{after && <span className={small}>{after}</span>}</>;
}

function TermRow({ term, lang }: { term: SearchTerm; lang?: string }) {
  const { t } = useT();
  const figure = useFigure();
  const times = t('reports.search.times');
  const value = 'whitespace-nowrap text-right font-mono text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-50';
  return (
    <li data-ui="Reports.searchTerm" className={`${ROW} py-1 sm:py-1.5`}>
      <span lang={lang} translate="no" className="col-span-4 min-w-0 text-[13px] font-medium leading-snug wrap-anywhere text-zinc-800 sm:col-span-1 dark:text-zinc-200">{term.term}</span>
      <PositionBar position={term.position} />
      <span translate="no" className={value}><Position position={term.position} /></span>
      <span translate="no" title={t('reports.search.clicks', { count: figure(term.clicks) })} className={value}>
        {figure(term.impressions)}<span className={`ml-0.5 font-sans text-[11px] font-normal ${MUTED}`}>{times}</span>
      </span>
      <span className="text-right font-mono text-xs">
        {/* From nothing the change is the impressions again: that it is new says more. */}
        {term.prev === 0 ? (
          <span title={t('reports.search.newDetail')} className="inline-flex h-[18px] items-center whitespace-nowrap rounded bg-emerald-100 px-1.5 font-sans text-[11px] font-medium leading-none text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
            {t('reports.search.new')}
          </span>
        ) : <Change value={term.impressions} from={term.prev} unit={times} better="up" />}
      </span>
    </li>
  );
}

function Group({ group }: { group: SearchTargets['groups'][number] }) {
  const { t } = useT();
  const shown = group.terms.filter(isShown);
  const hidden = group.terms.filter((term) => !isShown(term));
  const lang = group.lang || undefined;
  return (
    <li data-ui="Reports.searchGroup" className={`${GROUP} py-2`}>
      <div className="flex items-center gap-2.5 lg:flex-col lg:items-start lg:gap-1.5 lg:pt-1.5">
        <h3 className="text-[13px] font-semibold leading-snug">{group.label}</h3>
        <span role="img" aria-label={t('reports.search.shown', { shown: shown.length, total: group.terms.length })} className="flex flex-wrap gap-0.5">
          {group.terms.map((term, i) => <span key={i} title={term.term} className={`h-2 w-3 rounded-sm ${isShown(term) ? ACCENT_BG : 'bg-zinc-200 dark:bg-zinc-800'}`} />)}
        </span>
      </div>
      <div className="min-w-0">
        {shown.length > 0 && <ul className="max-lg:mt-0.5">{shown.map((term, i) => <TermRow key={i} term={term} lang={lang} />)}</ul>}
        {hidden.length > 0 && (
          <p className={`flex flex-wrap gap-x-3 gap-y-0.5 py-1 text-xs leading-relaxed lg:py-1.5 ${MUTED}`}>
            <span className="font-medium">{t('reports.search.none')}</span>
            {hidden.map((term, i) => (
              <span key={i} className="inline-flex min-w-0 items-center gap-x-1.5">
                <span lang={lang} translate="no" className="wrap-anywhere">{term.term}</span>
                {/* Shown the 7 days before and no more. */}
                {term.prev !== null && term.prev > 0 && <Change value={0} from={term.prev} unit={t('reports.search.times')} better="up" className="font-mono" />}
              </span>
            ))}
          </p>
        )}
      </div>
    </li>
  );
}

/** The target search words of a day's report, a group per language. */
export function SearchTargetsSection({ targets }: { targets: SearchTargets }) {
  const { t } = useT();
  const short = useShortDate();
  const terms = targets.groups.flatMap((group) => group.terms);
  const shown = terms.filter(isShown).length;
  const head = `text-[11px] font-medium ${MUTED}`;
  const period = targets.from && targets.to ? `${short(targets.from)} – ${short(targets.to)}` : '';
  return (
    <Panel title={t('reports.search.title')} icon={SEARCH_ICON} aside={period && <p translate="no" className={`px-1 text-xs tabular-nums ${MUTED}`}>{period}</p>}>
      <div data-ui="Reports.searchTargets" className={`${CARD} px-3 py-3 sm:px-4`}>
        <div className={`${GROUP} items-end border-b border-zinc-200 pb-1.5 dark:border-zinc-800`}>
          <p className={`${head} max-lg:mb-1`}>{t('reports.search.shown', { shown, total: terms.length })}</p>
          {shown > 0 && (
            <div className={ROW}>
              <span className={`${head} max-sm:hidden`}>{t('reports.search.col.term')}</span>
              <span className={`${head} col-span-2 max-sm:text-right`}>{t('reports.search.col.position')}</span>
              <span className={`${head} text-right`}>{t('reports.search.col.impressions')}</span>
              <span className={`${head} text-right`}>{t('reports.search.col.change')}</span>
            </div>
          )}
        </div>
        <ul className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
          {targets.groups.map((group, i) => <Group key={i} group={group} />)}
        </ul>
        {(shown > 0 || targets.note) && (
          <div className={`space-y-0.5 border-t border-zinc-200/70 pt-2.5 text-xs leading-relaxed dark:border-zinc-800/70 ${MUTED}`}>
            {shown > 0 && <p>{t('reports.search.pageOne')}</p>}
            {targets.note && <p>{targets.note}</p>}
          </div>
        )}
      </div>
    </Panel>
  );
}
