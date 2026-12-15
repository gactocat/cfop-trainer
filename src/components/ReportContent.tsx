'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { registerNoteContext } from '@/lib/dev-mode/diagnostics';
import { loadReleaseImage, type ReleaseDetail, type ReportDay } from '@/lib/reports/reports-client';
import type { ReleaseContent, ReleaseEffect, ReleaseImage, ReportContent, ReportMetric, ReportProposal, Verdict } from '@/lib/reports/reports-client';
import { AppModal } from './AppModal';
import { BreakdownBars, FunnelBands, MiniBars, Sparkline, TrendChart, useFigure, useShortDate } from './ReportCharts';
import { CARD, ChevronIcon, Icon, LINK, Panel } from './ui';

// A report and a release page drawn from their data (version 2,
// docs/reports.md) with the app's own panels, figures and charts, in its
// theme and at the reader's width. Each block a developer may write a note
// on carries a mark with the id of what it is about (`Reports.proposal#
// 2026-12-14-p1`, `Reports.effect#effect-<slug>`, `ReportRelease#release-
// <slug>`), and the screen tells a note the titles behind those ids
// (registerNoteContext), so a note names the proposal or release it is on.

export const releaseHref = (slug: string) => `/reports/release?slug=${encodeURIComponent(slug)}`;

/** The public repository, where a release's commits are. */
const COMMIT_URL = 'https://github.com/gactocat/cfop-trainer/commit/';

const STATUS_LOOK: Record<Verdict, string> = {
  measuring: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200',
  effective: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  working: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  no_change: 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-700/60 dark:text-zinc-200',
  inconclusive: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
};

/** A release's verdict as a small label: measuring, effective, no change, inconclusive or working. */
export function VerdictLabel({ status }: { status: Verdict }) {
  const { t } = useT();
  return (
    <span data-ui="Reports.status" className={`inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium leading-none ${STATUS_LOOK[status]}`}>
      {t(`reports.status.${status}` as MessageKey)}
    </span>
  );
}

const MUTED = 'text-zinc-500 dark:text-zinc-400';
const BODY = 'text-pretty text-sm leading-relaxed text-zinc-700 dark:text-zinc-300';

const INSIGHTS_ICON = <Icon><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z" /></Icon>;
const VISITORS_ICON = <Icon><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" /></Icon>;
const FIGURES_ICON = <Icon><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Icon>;
const RELEASES_ICON = <Icon><path d="M12 3v12M7 10l5 5 5-5" /><path d="M5 21h14" /></Icon>;
const PROPOSALS_ICON = <Icon><path d="M4 5h16v11H8l-4 4z" /></Icon>;
const TREND_ICON = <Icon><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></Icon>;
const AIM_ICON = <Icon><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" /></Icon>;
const VERDICT_ICON = <Icon><path d="M20 6 9 17l-5-5" /></Icon>;
const ABOUT_ICON = <Icon><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 12h7M9 16h7" /></Icon>;
const LOG_ICON = <Icon><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></Icon>;

/** A difference as "+4", "−3.2" or "±0". */
function useDiff() {
  const figure = useFigure();
  return (value: number | null, from: number | null) => {
    if (value === null || from === null) return '–';
    const diff = Math.round((value - from) * 10) / 10;
    if (diff === 0) return '±0';
    return `${diff > 0 ? '+' : '−'}${figure(Math.abs(diff))}`;
  };
}

function Tiles({ content }: { content: ReportContent }) {
  const { t } = useT();
  const figure = useFigure();
  const diff = useDiff();
  return (
    <div data-ui="Reports.tiles" className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
      {content.tiles.map((tile, i) => (
        <div key={i} data-ui="Reports.tile" className={`${CARD} flex min-w-0 flex-col px-3 pb-2.5 pt-3 sm:px-4`}>
          <p className="truncate text-xs font-medium text-zinc-600 dark:text-zinc-300">{tile.label}</p>
          <p translate="no" className="mt-1 flex items-baseline gap-1 font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            <span className="text-[26px] leading-none sm:text-3xl">{tile.value === null ? '–' : figure(tile.value)}</span>
            {tile.unit && <span className="font-sans text-sm font-medium text-zinc-500 dark:text-zinc-400">{tile.unit}</span>}
          </p>
          <p translate="no" className={`mt-1.5 flex flex-wrap gap-x-2.5 text-[11px] tabular-nums ${MUTED}`}>
            <span className="whitespace-nowrap">{t('reports.vsPrevious', { diff: diff(tile.value, tile.prev) })}</span>
            <span className="whitespace-nowrap">{t('reports.vsAverage', { diff: diff(tile.value, tile.avg) })}</span>
          </p>
          {tile.series.length > 0 && (
            <div className="mt-auto pt-2.5">
              <Sparkline series={tile.series} unit={tile.unit} label={t('reports.trendOf', { name: tile.label })} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Insights({ content }: { content: ReportContent }) {
  return (
    <Panel title="Insights" icon={INSIGHTS_ICON}>
      <ul className="grid gap-2.5 md:grid-cols-2">
        {content.insights.map((insight, i) => (
          <li key={i} data-ui="Reports.insight" className={`${CARD} px-4 py-3`}>
            <h3 className="text-pretty text-sm font-semibold leading-snug">{insight.title}</h3>
            {insight.body && <p className={`mt-1 ${BODY}`}>{insight.body}</p>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Visitors({ content }: { content: ReportContent }) {
  const { t } = useT();
  const blocks: { key: string; title: string; body: ReactNode; note?: string }[] = [
    ...(content.funnel.length > 0 ? [{ key: 'funnel', title: t('reports.funnel'), body: <FunnelBands steps={content.funnel} /> }] : []),
    ...content.breakdowns.map((breakdown, i) => ({ key: `b${i}`, title: breakdown.title, body: <BreakdownBars rows={breakdown.rows} />, note: breakdown.note })),
  ];
  if (blocks.length === 0) return null;
  return (
    <Panel title="Visitors" icon={VISITORS_ICON}>
      <div className="grid gap-2.5 md:grid-cols-2">
        {blocks.map((block) => (
          <section key={block.key} data-ui={block.key === 'funnel' ? 'Reports.funnelBlock' : 'Reports.breakdown'} className={`${CARD} px-4 py-3`}>
            <h3 className="mb-2.5 text-sm font-semibold">{block.title}</h3>
            {block.body}
            {block.note && <p className={`mt-2.5 text-pretty text-xs leading-relaxed ${MUTED}`}>{block.note}</p>}
          </section>
        ))}
      </div>
    </Panel>
  );
}

/** The figures in groups: a figure and the parts under it, kept together. */
function groupsOf(metrics: ReportMetric[]): ReportMetric[][] {
  const groups: ReportMetric[][] = [];
  for (const metric of metrics) {
    if (metric.level === 1 && groups.length > 0) groups[groups.length - 1].push(metric);
    else groups.push([metric]);
  }
  return groups;
}

/** Two columns of whole groups, about as long as each other. */
function halves(groups: ReportMetric[][]): ReportMetric[][][] {
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  let count = 0;
  let split = groups.length;
  for (let i = 0; i < groups.length; i++) {
    if (count >= total / 2) { split = i; break; }
    count += groups[i].length;
  }
  return [groups.slice(0, split), groups.slice(split)].filter((half) => half.length > 0);
}

const ROW = 'grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem_3.25rem] items-center gap-x-2 sm:grid-cols-[minmax(0,1fr)_7rem_3.25rem_3.25rem_3.5rem] sm:gap-x-3 lg:grid-cols-[minmax(0,1fr)_14rem_4rem_4rem_4rem] xl:grid-cols-[minmax(0,1fr)_7rem_3.25rem_3.25rem_3.5rem]';

function FigureRows({ groups, date, second }: { groups: ReportMetric[][]; date: string; second: boolean }) {
  const { t } = useT();
  const figure = useFigure();
  const diff = useDiff();
  const head = `text-[11px] font-medium ${MUTED}`;
  return (
    <div className={`min-w-0 ${second ? 'max-xl:border-t max-xl:border-zinc-200/70 dark:max-xl:border-zinc-800/70' : ''}`}>
      <div className={`${ROW} border-b border-zinc-200 pb-1.5 dark:border-zinc-800 ${second ? 'max-xl:hidden' : ''}`}>
        <span className={head}><span className="max-sm:hidden">{t('reports.col.item')}</span><span className="sm:hidden">{t('reports.col.trend')}</span></span>
        <span className={`${head} max-sm:hidden`}>{t('reports.col.trend')}</span>
        <span className={`${head} text-right`}>{t('reports.col.day')}</span>
        <span className={`${head} text-right`}>{t('reports.col.vsPrevious')}</span>
        <span className={`${head} text-right`}>{t('reports.col.vsAverage')}</span>
      </div>
      {groups.map((group, g) => (
        <div key={g} className="border-b border-zinc-200/70 py-1 last:border-b-0 dark:border-zinc-800/70">
          {group.map((metric, i) => (
            <div key={i} data-ui="Reports.figure" className={`${ROW} gap-y-1 py-1.5`}>
              <span className={`col-span-4 min-w-0 text-[13px] leading-snug sm:col-span-1 ${metric.level === 1 ? `pl-3.5 ${MUTED}` : 'font-medium text-zinc-800 dark:text-zinc-200'}`}>{metric.label}</span>
              <span className="min-w-0">
                {metric.series.length > 0 && <MiniBars series={metric.series} unit={metric.unit} date={date} label={t('reports.trendOf', { name: metric.label })} />}
              </span>
              <span translate="no" className="text-right font-mono text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                {metric.value === null ? '–' : figure(metric.value, metric.unit === '%' ? '%' : '')}
              </span>
              <span translate="no" className={`text-right font-mono text-xs tabular-nums ${MUTED}`}>{diff(metric.value, metric.prev)}</span>
              <span translate="no" className={`text-right font-mono text-xs tabular-nums ${MUTED}`}>{diff(metric.value, metric.avg)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function ExactTable({ metrics }: { metrics: ReportMetric[] }) {
  const { t } = useT();
  const figure = useFigure();
  const cell = 'px-2 py-1.5 text-right font-mono text-xs tabular-nums';
  return (
    <details data-ui="Reports.exactTable" className="group mt-3">
      <summary className={`press-dim inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium ${MUTED}`}>
        <ChevronIcon className="size-3.5 transition-transform group-open:rotate-90" />
        {t('reports.exactTable')}
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full max-w-2xl text-[13px]">
          <thead>
            <tr className={`border-b border-zinc-200 text-[11px] dark:border-zinc-800 ${MUTED}`}>
              <th className="px-2 pb-1 text-left font-medium">{t('reports.col.item')}</th>
              <th className="px-2 pb-1 text-right font-medium">{t('reports.col.day')}</th>
              <th className="px-2 pb-1 text-right font-medium">{t('reports.col.previous')}</th>
              <th className="px-2 pb-1 text-right font-medium">{t('reports.col.average')}</th>
            </tr>
          </thead>
          <tbody translate="no" className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
            {metrics.map((metric, i) => (
              <tr key={i}>
                <td translate="yes" className={`px-2 py-1.5 ${metric.level === 1 ? `pl-6 ${MUTED}` : ''}`}>{metric.label}</td>
                {[metric.value, metric.prev, metric.avg].map((value, j) => <td key={j} className={cell}>{value === null ? '–' : figure(value)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Figures({ content, date }: { content: ReportContent; date: string }) {
  const columns = halves(groupsOf(content.metrics));
  return (
    <Panel title="Figures" icon={FIGURES_ICON}>
      <div className={`${CARD} px-3 py-3 sm:px-4`}>
        {/* Two columns where both have room for their names; one, with one head, below that. */}
        <div className="grid gap-x-8 xl:grid-cols-2">
          {columns.map((groups, i) => <FigureRows key={i} groups={groups} date={date} second={i > 0} />)}
        </div>
      </div>
      <ExactTable metrics={content.metrics} />
    </Panel>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className={`text-[11px] font-medium ${MUTED}`}>{label}</p>
      <p className="mt-0.5 text-pretty text-[13px] leading-relaxed text-zinc-800 dark:text-zinc-200">{children}</p>
    </div>
  );
}

function Effects({ content, linked }: { content: ReportContent; linked: string[] }) {
  const { t } = useT();
  return (
    <Panel title="Releases" icon={RELEASES_ICON}>
      <ul className="grid gap-2.5 md:grid-cols-2">
        {content.effects.map((effect, i) => (
          <li key={i} id={`effect-${effect.slug || i + 1}`} data-ui="Reports.effect" className={`${CARD} flex flex-col px-4 py-3`}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 text-sm font-semibold leading-snug">{effect.title}</h3>
              <VerdictLabel status={effect.verdict} />
            </div>
            {(effect.released || effect.metric) && (
              <p className={`mt-0.5 text-xs ${MUTED}`}>
                {[effect.released && t('reports.releasedOn', { date: effect.released }), effect.metric && t('reports.watched', { metric: effect.metric })].filter(Boolean).join(' · ')}
              </p>
            )}
            {(effect.before || effect.after) && (
              <div className="mt-2.5 grid grid-cols-2 gap-3 rounded-lg bg-surface-inset px-3 py-2">
                <Labelled label={t('reports.before')}>{effect.before || '–'}</Labelled>
                <Labelled label={t('reports.after')}>{effect.after || '–'}</Labelled>
              </div>
            )}
            {effect.comment && <p className={`mt-2.5 ${BODY}`}>{effect.comment}</p>}
            {effect.slug && linked.includes(effect.slug) && (
              <Link href={releaseHref(effect.slug)} data-ui="Reports.effectLink" className={`${LINK} mt-auto inline-flex items-center gap-0.5 self-start pt-2.5 text-xs`}>
                {t('reports.openRelease')}<ChevronIcon className="size-3.5" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function Proposals({ proposals }: { proposals: ReportProposal[] }) {
  const { t } = useT();
  return (
    <Panel title="Proposals" icon={PROPOSALS_ICON}>
      {proposals.length === 0 ? <p className={`px-1 text-sm ${MUTED}`}>{t('reports.noProposals')}</p> : (
        <ol className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {proposals.map((proposal) => (
            <li key={proposal.id} id={proposal.id} data-ui="Reports.proposal" className={`${CARD} px-4 py-3`}>
              <p translate="no" className={`font-mono text-[11px] ${MUTED}`}>{proposal.id}</p>
              <h3 className="mt-0.5 text-sm font-semibold leading-snug">{proposal.title}</h3>
              {proposal.text && (
                <div className="mt-2.5 space-y-2">
                  {proposal.text.why && <Labelled label={t('reports.why')}>{proposal.text.why}</Labelled>}
                  {proposal.text.what && <Labelled label={t('reports.what')}>{proposal.text.what}</Labelled>}
                  {proposal.text.note && (
                    <p className="rounded-lg bg-surface-inset px-3 py-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                      <span className="font-medium">{t('reports.later')}</span> {proposal.text.note}
                    </p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Notes({ notes }: { notes: string[] }) {
  const { t } = useT();
  if (notes.length === 0) return null;
  return (
    <details data-ui="Reports.notes" className="group px-1">
      <summary className={`press-dim inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium ${MUTED}`}>
        <ChevronIcon className="size-3.5 transition-transform group-open:rotate-90" />
        {t('reports.notes')}
      </summary>
      <ul className={`mt-2 max-w-3xl list-disc space-y-1 pl-5 text-xs leading-relaxed ${MUTED}`}>
        {notes.map((note, i) => <li key={i}>{note}</li>)}
      </ul>
    </details>
  );
}

/** Tells a developer note which proposal or feature each marked block is (the ids in its path). */
function useNoteTitles(name: string, read: () => unknown) {
  const ref = useRef(read);
  useEffect(() => { ref.current = read; });
  useEffect(() => registerNoteContext(name, () => ref.current()), [name]);
}

/** A version 2 day: the tiles, insights, visitors, figures, releases, proposals and notes. */
export function DayReport({ report, content }: { report: ReportDay; content: ReportContent }) {
  useNoteTitles('report', () => ({
    date: report.date,
    proposals: report.proposals.map((proposal) => ({ id: proposal.id, title: proposal.title })),
    effects: content.effects.map((effect, i) => ({ id: `effect-${effect.slug || i + 1}`, slug: effect.slug || null, title: effect.title })),
  }));
  return (
    <>
      {content.tiles.length > 0 && <Tiles content={content} />}
      {content.insights.length > 0 && <Insights content={content} />}
      <Visitors content={content} />
      {content.metrics.length > 0 && <Figures content={content} date={report.date} />}
      {content.effects.length > 0 && <Effects content={content} linked={report.linked} />}
      <Proposals proposals={report.proposals} />
      <Notes notes={content.notes} />
    </>
  );
}

/** A release's screenshot, read through the reports' route (a private repository), larger on a press. */
function ReleaseFigure({ image }: { image: ReleaseImage }) {
  const { t } = useT();
  const [state, setState] = useState<{ path: string; url: string | null; failed: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    loadReleaseImage(image.path).then(
      (blob) => {
        url = URL.createObjectURL(blob);
        if (live) setState({ path: image.path, url, failed: false });
        else URL.revokeObjectURL(url);
      },
      (error: unknown) => {
        console.warn('A release image was not loaded', error);
        if (live) setState({ path: image.path, url: null, failed: true });
      },
    );
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [image.path]);
  const shown = state?.path === image.path ? state : null;
  const alt = image.alt || image.caption;
  return (
    <figure data-ui="Reports.releaseImage" className="min-w-0">
      {shown?.url ? (
        <button type="button" onClick={() => setOpen(true)} aria-label={`${t('reports.enlarge')}: ${alt}`}
          className="press-shrink block w-full overflow-hidden rounded-lg border border-zinc-200 bg-surface-inset dark:border-zinc-800">
          {/* A blob URL from the route, which next/image cannot load. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.url} alt={alt} className="mx-auto block max-h-[28rem] w-auto max-w-full object-contain" />
        </button>
      ) : (
        <div className="flex h-48 items-center justify-center rounded-lg border border-zinc-200 bg-surface-inset text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          {shown?.failed ? t('reports.imageFailed') : <LoaderAreaDot />}
        </div>
      )}
      {image.caption && <figcaption className={`mt-1.5 text-xs leading-relaxed ${MUTED}`}>{image.caption}</figcaption>}
      {open && shown?.url && (
        <AppModal title={image.caption || alt} wide onClose={() => setOpen(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.url} alt={alt} className="mx-auto block max-h-[80vh] w-auto max-w-full object-contain" />
        </AppModal>
      )}
    </figure>
  );
}

/** A quiet mark while an image loads (its box keeps the place). */
const LoaderAreaDot = () => <span className="size-2 animate-pulse rounded-full bg-zinc-400 dark:bg-zinc-500" />;

function About({ content }: { content: ReleaseContent }) {
  const { t } = useT();
  if (content.sections.length + content.images.length + content.commits.length + content.links.length === 0) return null;
  return (
    <Panel title="About" icon={ABOUT_ICON}>
      <div data-ui="Reports.releaseAbout" className={`${CARD} space-y-4 px-4 py-4 sm:px-5`}>
        {content.sections.map((section, i) => (
          <section key={i} data-ui="Reports.releaseSection">
            {section.heading && <h3 className="mb-1 text-sm font-semibold">{section.heading}</h3>}
            {section.body.split(/\n{2,}/).map((paragraph, j) => (
              <p key={j} className={`${BODY} whitespace-pre-line [&+p]:mt-2`}>{paragraph}</p>
            ))}
          </section>
        ))}
        {content.images.length > 0 && (
          <div className={`grid gap-4 ${content.images.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {content.images.map((image) => <ReleaseFigure key={image.path} image={image} />)}
          </div>
        )}
        {(content.links.length > 0 || content.commits.length > 0) && (
          <div className="flex flex-wrap gap-x-6 gap-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            {content.links.length > 0 && (
              <div data-ui="Reports.releaseLinks">
                <p className={`text-[11px] font-medium ${MUTED}`}>{t('reports.links')}</p>
                <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
                  {content.links.map((link) => <li key={link.path}><Link href={link.path} className={LINK}>{link.label}</Link></li>)}
                </ul>
              </div>
            )}
            {content.commits.length > 0 && (
              <div data-ui="Reports.releaseCommits">
                <p className={`text-[11px] font-medium ${MUTED}`}>{t('reports.commits')}</p>
                <ul translate="no" className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs">
                  {content.commits.map((sha) => (
                    <li key={sha}><a href={`${COMMIT_URL}${sha}`} target="_blank" rel="noreferrer" className={LINK}>{sha.slice(0, 7)}</a></li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

/** A larger release's effect: the aim and verdict, the figure's trend, and the log. */
function Effect({ release, effect }: { release: ReleaseDetail; effect: ReleaseEffect }) {
  const { t } = useT();
  const short = useShortDate();
  const label = useMemo(() => t('reports.trendOf', { name: effect.metric || release.title }), [t, effect.metric, release.title]);
  return (
    <>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2 lg:items-start">
        <Panel title="Aim" icon={AIM_ICON}>
          <div data-ui="Reports.effectAim" className={`${CARD} space-y-2.5 px-4 py-3`}>
            {effect.aim && <p className={BODY}>{effect.aim}</p>}
            {effect.metric && <Labelled label={t('reports.metric')}>{effect.metric}</Labelled>}
          </div>
        </Panel>
        <Panel title="Verdict" icon={VERDICT_ICON}>
          <div data-ui="Reports.effectVerdict" className={`${CARD} space-y-2.5 px-4 py-3`}>
            {(effect.before || effect.after) && (
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-inset px-3 py-2">
                <Labelled label={t('reports.before')}>{effect.before || '–'}</Labelled>
                <Labelled label={t('reports.after')}>{effect.after || '–'}</Labelled>
              </div>
            )}
            <div className="flex items-start gap-2">
              <VerdictLabel status={effect.status} />
              {effect.closed && <span className={`text-xs ${MUTED}`}>{t('reports.closed')}</span>}
              {effect.verdict_comment && <p className={`${BODY} -mt-0.5`}>{effect.verdict_comment}</p>}
            </div>
            {effect.next_step && <Labelled label={t('reports.nextStep')}>{effect.next_step}</Labelled>}
          </div>
        </Panel>
      </div>
      {effect.series.length > 0 && (
        <Panel title="Trend" icon={TREND_ICON}>
          <div data-ui="Reports.effectTrend" className={`${CARD} px-3 pb-3 pt-2 sm:px-4`}>
            <TrendChart series={effect.series} unit={effect.unit} released={release.released} baseline={effect.baseline} label={label} />
          </div>
        </Panel>
      )}
      {effect.log.length > 0 && (
        <Panel title="Log" icon={LOG_ICON}>
          <ol data-ui="Reports.effectLog" className={`${CARD} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {effect.log.map((entry, i) => (
              <li key={i} className="flex gap-3 px-4 py-2.5">
                <span translate="no" className={`w-12 shrink-0 pt-px font-mono text-xs tabular-nums ${MUTED}`}>{entry.date ? short(entry.date) : ''}</span>
                <p className="min-w-0 text-pretty text-[13px] leading-relaxed text-zinc-800 dark:text-zinc-200">{entry.text}</p>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </>
  );
}

/** A version 2 release page: what changed, with its screenshots, and (a larger one) its effect. */
export function ReleaseReport({ release, content }: { release: ReleaseDetail; content: ReleaseContent }) {
  useNoteTitles('release', () => ({ id: `release-${release.slug}`, slug: release.slug, title: release.title, released: release.released }));
  return (
    <>
      <About content={content} />
      {content.effect && <Effect release={release} effect={content.effect} />}
    </>
  );
}
