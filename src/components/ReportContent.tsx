'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { registerNoteContext } from '@/lib/dev-mode/diagnostics';
import { loadReleaseImage, type ReleaseDetail, type ReportDay } from '@/lib/reports/reports-client';
import type { ReleaseContent, ReleaseEffect, ReleaseImage, ReportContent, ReportMetric, ReportProposal, ReportTile, Verdict } from '@/lib/reports/reports-client';
import { AppModal } from './AppModal';
import { SearchTargetsSection } from './ReportSearch';
import { SmartCubeSection } from './ReportSmartCube';
import { BreakdownBars, Change, FunnelBands, MiniBars, Sparkline, TrendChart, useFigure, useShortDate } from './ReportCharts';
import { CARD, ChevronIcon, Icon, LINK, Panel, STATUS_TAG } from './ui';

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
    <span data-ui="Reports.status" className={`${STATUS_TAG} ${STATUS_LOOK[status]}`}>
      {t(`reports.status.${status}` as MessageKey)}
    </span>
  );
}

export const MUTED = 'text-faint';
const BODY = 'text-pretty text-read leading-relaxed text-secondary';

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

/** Figures as tiles: two a row on a phone, four on a wide screen (three when there are three). */
export function Tiles({ tiles }: { tiles: ReportTile[] }) {
  const { t } = useT();
  const figure = useFigure();
  return (
    <div data-ui="Reports.tiles" className={`grid grid-cols-2 gap-item ${tiles.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
      {tiles.map((tile, i) => (
        <div key={i} data-ui="Reports.tile" className={`${CARD} flex min-w-0 flex-col px-surface pb-surface pt-surface`}>
          <p className="truncate text-note font-medium text-faint">{tile.label}</p>
          <p translate="no" className="mt-pair flex items-baseline gap-pair font-mono font-semibold tabular-nums text-body">
            <span className="text-hero leading-none">{tile.value === null ? '–' : figure(tile.value)}</span>
            {tile.unit && <span className="font-sans text-read font-medium text-faint">{tile.unit}</span>}
          </p>
          <dl className="mt-item grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-item gap-y-pair text-note">
            <dt className={MUTED}>{t('reports.col.previous')}</dt>
            <dd className="min-w-0"><Change value={tile.value} from={tile.prev} unit={tile.unit} better={tile.better} share /></dd>
            <dt className={MUTED}>{t('reports.col.average')}</dt>
            <dd className="min-w-0"><Change value={tile.value} from={tile.avg} unit={tile.unit} better={tile.better} share /></dd>
          </dl>
          {tile.series.length > 0 && (
            <div className="mt-auto pt-part">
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
      <ul className="grid gap-item md:grid-cols-2">
        {content.insights.map((insight, i) => (
          <li key={i} data-ui="Reports.insight" className={`${CARD} px-surface py-surface`}>
            <h3 className="text-pretty text-read font-semibold leading-snug">{insight.title}</h3>
            {insight.body && <p className={`mt-pair ${BODY}`}>{insight.body}</p>}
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
    ...content.breakdowns.map((breakdown, i) => ({ key: `b${i}`, title: breakdown.title, body: <BreakdownBars rows={breakdown.rows} unit={breakdown.unit} />, note: breakdown.note })),
  ];
  if (blocks.length === 0) return null;
  return (
    <Panel title="Visitors" icon={VISITORS_ICON}>
      <div className="grid gap-item md:grid-cols-2">
        {blocks.map((block) => (
          <section key={block.key} data-ui={block.key === 'funnel' ? 'Reports.funnelBlock' : 'Reports.breakdown'} className={`${CARD} px-surface py-surface`}>
            <h3 className="mb-part text-read font-semibold">{block.title}</h3>
            {block.body}
            {block.note && <p className="mt-part text-pretty text-read leading-relaxed text-secondary">{block.note}</p>}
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

const ROW = 'grid grid-cols-[minmax(0,1fr)_5.5rem_6.75rem_6.75rem] items-center gap-x-item sm:grid-cols-[minmax(0,1fr)_8rem_5.5rem_7rem_7rem] sm:gap-x-part lg:grid-cols-[minmax(0,1fr)_16rem_6.5rem_8rem_8rem] lg:gap-x-area';

function FigureRows({ groups, date }: { groups: ReportMetric[][]; date: string }) {
  const { t } = useT();
  const figure = useFigure();
  const head = `text-note font-medium ${MUTED}`;
  return (
    <div className="min-w-0">
      <div className={`${ROW} border-b border-zinc-200 pb-item dark:border-zinc-800`}>
        <span className={head}><span className="max-sm:hidden">{t('reports.col.item')}</span><span className="sm:hidden">{t('reports.col.trend')}</span></span>
        <span className={`${head} max-sm:hidden`}>{t('reports.col.trend')}</span>
        <span className={`${head} text-right`}>{t('reports.col.day')}</span>
        <span className={`${head} text-right`}>{t('reports.col.vsPrevious')}</span>
        <span className={`${head} text-right`}>{t('reports.col.vsAverage')}</span>
      </div>
      {groups.map((group, g) => (
        <div key={g} className="border-b border-zinc-200/70 py-pair last:border-b-0 dark:border-zinc-800/70">
          {group.map((metric, i) => (
            <div key={i} data-ui="Reports.figure" className={`${ROW} gap-y-pair py-pair`}>
              <span className={`col-span-4 min-w-0 text-read leading-snug sm:col-span-1 ${metric.level === 1 ? `pl-area ${MUTED}` : 'font-medium text-body'}`}>{metric.label}</span>
              <span className="min-w-0">
                {metric.series.length > 0 && <MiniBars series={metric.series} unit={metric.unit} date={date} label={t('reports.trendOf', { name: metric.label })} />}
              </span>
              <span translate="no" className="text-right font-mono text-read font-semibold tabular-nums text-body">
                {metric.value === null ? '–' : <>{figure(metric.value)}<Unit unit={metric.unit} /></>}
              </span>
              <span className="text-right font-mono text-note"><Change value={metric.value} from={metric.prev} unit={metric.unit} better={metric.better} /></span>
              <span className="text-right font-mono text-note"><Change value={metric.value} from={metric.avg} unit={metric.unit} better={metric.better} /></span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** A figure's unit after its value, smaller and in the text's face (a share's % stays with the figure). */
function Unit({ unit }: { unit: string }) {
  if (!unit) return null;
  if (unit === '%') return <>%</>;
  return <span className="ml-px font-sans text-note font-normal text-faint">{unit}</span>;
}

function ExactTable({ metrics }: { metrics: ReportMetric[] }) {
  const { t } = useT();
  const figure = useFigure();
  const cell = 'px-item py-pair text-right font-mono text-note tabular-nums';
  return (
    <details data-ui="Reports.exactTable" className="group mt-part">
      <summary className={`press-dim inline-flex pointer-coarse:min-h-row cursor-pointer list-none items-center gap-pair text-read font-medium ${MUTED}`}>
        <ChevronIcon className="size-3.5 transition-transform group-open:rotate-90" />
        {t('reports.exactTable')}
      </summary>
      <div className="mt-item overflow-x-auto">
        <table className="w-full max-w-2xl text-read">
          <thead>
            <tr className={`border-b border-zinc-200 text-note dark:border-zinc-800 ${MUTED}`}>
              <th className="px-item pb-pair text-left font-medium">{t('reports.col.item')}</th>
              <th className="px-item pb-pair text-right font-medium">{t('reports.col.day')}</th>
              <th className="px-item pb-pair text-right font-medium">{t('reports.col.previous')}</th>
              <th className="px-item pb-pair text-right font-medium">{t('reports.col.average')}</th>
            </tr>
          </thead>
          <tbody translate="no" className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
            {metrics.map((metric, i) => (
              <tr key={i}>
                <td translate="yes" className={`px-item py-pair ${metric.level === 1 ? `pl-area ${MUTED}` : ''}`}>{metric.label}</td>
                {[metric.value, metric.prev, metric.avg].map((value, j) => <td key={j} className={cell}>{value === null ? '–' : figure(value, metric.unit)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Figures({ content, date }: { content: ReportContent; date: string }) {
  return (
    <Panel title="Figures" icon={FIGURES_ICON}>
      <div className={`${CARD} px-surface py-surface`}>
        {/* One column: each row's changes carry their units, which two columns had no room for. */}
        <FigureRows groups={groupsOf(content.metrics)} date={date} />
      </div>
      <ExactTable metrics={content.metrics} />
    </Panel>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className={`text-note font-medium ${MUTED}`}>{label}</p>
      <p className="mt-pair text-pretty text-read leading-relaxed text-secondary">{children}</p>
    </div>
  );
}

function Effects({ content, linked }: { content: ReportContent; linked: string[] }) {
  const { t } = useT();
  return (
    <Panel title="Releases" icon={RELEASES_ICON}>
      <ul className="grid gap-item md:grid-cols-2">
        {content.effects.map((effect, i) => (
          <li key={i} id={`effect-${effect.slug || i + 1}`} data-ui="Reports.effect" className={`${CARD} flex flex-col px-surface py-surface`}>
            <div className="flex items-start justify-between gap-part">
              <h3 className="min-w-0 text-read font-semibold leading-snug">{effect.title}</h3>
              <VerdictLabel status={effect.verdict} />
            </div>
            {(effect.released || effect.metric) && (
              <p className={`mt-pair text-note ${MUTED}`}>
                {[effect.released && t('reports.releasedOn', { date: effect.released }), effect.metric && t('reports.watched', { metric: effect.metric })].filter(Boolean).join(' · ')}
              </p>
            )}
            {(effect.before || effect.after) && (
              <div className="mt-part grid grid-cols-2 gap-part rounded-surface bg-surface-inset px-surface py-item">
                <Labelled label={t('reports.before')}>{effect.before || '–'}</Labelled>
                <Labelled label={t('reports.after')}>{effect.after || '–'}</Labelled>
              </div>
            )}
            {effect.comment && <p className={`mt-part ${BODY}`}>{effect.comment}</p>}
            {effect.slug && linked.includes(effect.slug) && (
              <Link href={releaseHref(effect.slug)} data-ui="Reports.effectLink" className={`${LINK} mt-auto inline-flex underline items-center gap-pair self-start pt-part text-read`}>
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
      {proposals.length === 0 ? <p className="px-pair text-read text-secondary">{t('reports.noProposals')}</p> : (
        <ol className="grid gap-item md:grid-cols-2 xl:grid-cols-3">
          {proposals.map((proposal) => (
            <li key={proposal.id} id={proposal.id} data-ui="Reports.proposal" className={`${CARD} px-surface py-surface`}>
              <p translate="no" className={`font-mono text-note ${MUTED}`}>{proposal.id}</p>
              <h3 className="mt-pair text-read font-semibold leading-snug">{proposal.title}</h3>
              {proposal.text && (
                <div className="mt-part space-y-item">
                  {proposal.text.why && <Labelled label={t('reports.why')}>{proposal.text.why}</Labelled>}
                  {proposal.text.what && <Labelled label={t('reports.what')}>{proposal.text.what}</Labelled>}
                  {proposal.text.note && (
                    <p className="rounded-surface bg-surface-inset px-surface py-item text-read leading-relaxed text-secondary">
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
    <details data-ui="Reports.notes" className="group px-pair">
      <summary className={`press-dim inline-flex pointer-coarse:min-h-row cursor-pointer list-none items-center gap-pair text-read font-medium ${MUTED}`}>
        <ChevronIcon className="size-3.5 transition-transform group-open:rotate-90" />
        {t('reports.notes')}
      </summary>
      <ul className="mt-item max-w-3xl list-disc space-y-pair pl-area text-read leading-relaxed text-secondary">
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

/** A version 2 day: the tiles, insights, visitors, the target search words and the smart cube (when it has them), figures, releases, proposals and notes. */
export function DayReport({ report, content }: { report: ReportDay; content: ReportContent }) {
  useNoteTitles('report', () => ({
    date: report.date,
    proposals: report.proposals.map((proposal) => ({ id: proposal.id, title: proposal.title })),
    effects: content.effects.map((effect, i) => ({ id: `effect-${effect.slug || i + 1}`, slug: effect.slug || null, title: effect.title })),
  }));
  return (
    <>
      {content.tiles.length > 0 && <Tiles tiles={content.tiles} />}
      {content.insights.length > 0 && <Insights content={content} />}
      <Visitors content={content} />
      {content.searchTargets && <SearchTargetsSection targets={content.searchTargets} />}
      {content.smartCube && <SmartCubeSection section={content.smartCube} />}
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
          className="press-shrink block w-full overflow-hidden rounded-surface border border-zinc-200 bg-surface-inset dark:border-zinc-800">
          {/* A blob URL from the route, which next/image cannot load. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.url} alt={alt} className="mx-auto block max-h-[28rem] w-auto max-w-full object-contain" />
        </button>
      ) : (
        <div className="flex h-48 items-center justify-center rounded-surface border border-zinc-200 bg-surface-inset text-read text-secondary dark:border-zinc-800">
          {shown?.failed ? t('reports.imageFailed') : <LoaderAreaDot />}
        </div>
      )}
      {image.caption && <figcaption className="mt-item text-read leading-relaxed text-secondary">{image.caption}</figcaption>}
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
      <div data-ui="Reports.releaseAbout" className={`${CARD} space-y-area px-surface py-surface`}>
        {content.sections.map((section, i) => (
          <section key={i} data-ui="Reports.releaseSection">
            {section.heading && <h3 className="mb-pair text-read font-semibold">{section.heading}</h3>}
            {section.body.split(/\n{2,}/).map((paragraph, j) => (
              <p key={j} className={`${BODY} whitespace-pre-line [&+p]:mt-item`}>{paragraph}</p>
            ))}
          </section>
        ))}
        {content.images.length > 0 && (
          <div className={`grid gap-area ${content.images.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {content.images.map((image) => <ReleaseFigure key={image.path} image={image} />)}
          </div>
        )}
        {(content.links.length > 0 || content.commits.length > 0) && (
          <div className="flex flex-wrap gap-x-area gap-y-part border-t border-zinc-200 pt-part dark:border-zinc-800">
            {content.links.length > 0 && (
              <div data-ui="Reports.releaseLinks">
                <p className={`text-note font-medium ${MUTED}`}>{t('reports.links')}</p>
                <ul className="mt-pair flex flex-wrap gap-x-part gap-y-pair text-read">
                  {content.links.map((link) => <li key={link.path}><Link href={link.path} className={`${LINK} underline`}>{link.label}</Link></li>)}
                </ul>
              </div>
            )}
            {content.commits.length > 0 && (
              <div data-ui="Reports.releaseCommits">
                <p className={`text-note font-medium ${MUTED}`}>{t('reports.commits')}</p>
                <ul translate="no" className="mt-pair flex flex-wrap gap-x-part gap-y-pair font-mono text-note">
                  {content.commits.map((sha) => (
                    <li key={sha}><a href={`${COMMIT_URL}${sha}`} target="_blank" rel="noreferrer" className={`${LINK} underline`}>{sha.slice(0, 7)}</a></li>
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
      <div className="grid gap-area lg:grid-cols-2 lg:items-start">
        <Panel title="Aim" icon={AIM_ICON}>
          <div data-ui="Reports.effectAim" className={`${CARD} space-y-item px-surface py-surface`}>
            {effect.aim && <p className={BODY}>{effect.aim}</p>}
            {effect.metric && <Labelled label={t('reports.metric')}>{effect.metric}</Labelled>}
          </div>
        </Panel>
        <Panel title="Verdict" icon={VERDICT_ICON}>
          <div data-ui="Reports.effectVerdict" className={`${CARD} space-y-item px-surface py-surface`}>
            {(effect.before || effect.after) && (
              <div className="grid grid-cols-2 gap-part rounded-surface bg-surface-inset px-surface py-item">
                <Labelled label={t('reports.before')}>{effect.before || '–'}</Labelled>
                <Labelled label={t('reports.after')}>{effect.after || '–'}</Labelled>
              </div>
            )}
            <div className="flex items-start gap-item">
              <VerdictLabel status={effect.status} />
              {effect.closed && <span className={`text-note ${MUTED}`}>{t('reports.closed')}</span>}
              {effect.verdict_comment && <p className={`${BODY}`}>{effect.verdict_comment}</p>}
            </div>
            {effect.next_step && <Labelled label={t('reports.nextStep')}>{effect.next_step}</Labelled>}
          </div>
        </Panel>
      </div>
      {effect.series.length > 0 && (
        <Panel title="Trend" icon={TREND_ICON}>
          <div data-ui="Reports.effectTrend" className={`${CARD} px-surface pb-surface pt-surface`}>
            <TrendChart series={effect.series} unit={effect.unit} released={release.released} baseline={effect.baseline} label={label} />
          </div>
        </Panel>
      )}
      {effect.log.length > 0 && (
        <Panel title="Log" icon={LOG_ICON}>
          <ol data-ui="Reports.effectLog" className={`${CARD} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {effect.log.map((entry, i) => (
              <li key={i} className="flex gap-part px-surface py-item">
                <span translate="no" className={`w-12 shrink-0 pt-px font-mono text-note tabular-nums ${MUTED}`}>{entry.date ? short(entry.date) : ''}</span>
                <p className="min-w-0 text-pretty text-read leading-relaxed text-secondary">{entry.text}</p>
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
