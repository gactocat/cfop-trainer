'use client';

import type { ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { CONNECT_STEPS, type AttemptResult, type SmartCubeAttempt, type SmartCubeReport } from '@/lib/reports/report-content';
import { ACCENT_BG, BreakdownBars, FunnelBands } from './ReportCharts';
import { Tiles } from './ReportContent';
import { CARD, ChevronIcon, Panel, SmartCubeIcon } from './ui';

// A day's smart cube section (docs/reports.md, `smart_cube`): its own tiles,
// the path through connecting a cube, breakdowns (brand, OS and browser, the
// stage that failed), and each attempt to connect with how far it went. A
// report without it shows nothing here.

const MUTED = 'text-zinc-500 dark:text-zinc-400';
/** Attempts shown before the rest are folded. */
const SHOWN = 10;

/** Brands as people know them (names, not translated). */
const BRAND_NAMES: Record<string, string> = { gan: 'GAN', moyu: 'MoYu', qiyi: 'QiYi', giiker: 'Giiker', gocube: 'GoCube' };

const RESULT_LOOK: Record<AttemptResult, string> = {
  connected: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  failed: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200',
  left: 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-700/60 dark:text-zinc-200',
};

function ResultLabel({ result }: { result: AttemptResult }) {
  const { t } = useT();
  return (
    <span className={`inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium leading-none ${RESULT_LOOK[result]}`}>
      {t(`reports.cube.result.${result}` as MessageKey)}
    </span>
  );
}

/**
 * How far an attempt went, a segment a step: those it went through in the
 * accent, one it skipped (a cube with no MAC step, a device that picks no
 * brand) as an outline, where a failure stopped in orange, the rest grey.
 */
function StepTrack({ attempt }: { attempt: SmartCubeAttempt }) {
  const { t } = useT();
  const last = Math.max(-1, ...attempt.steps.map((step) => CONNECT_STEPS.indexOf(step)));
  const name = (i: number) => t(`reports.cube.step.${CONNECT_STEPS[i]}` as MessageKey);
  const reached = last >= 0 ? name(last) : '–';
  return (
    <div className="flex min-w-0 items-center gap-2">
      <ol aria-label={t('reports.cube.reached', { step: reached })} className="flex shrink-0 gap-0.5">
        {CONNECT_STEPS.map((step, i) => {
          const done = attempt.steps.includes(step);
          const stopped = attempt.result === 'failed' && i === last + 1;
          const look = done ? ACCENT_BG
            : stopped ? 'bg-orange-500 dark:bg-orange-400'
              // The iOS app sends no steps before connecting: nothing skipped there, only not known.
              : i < last && attempt.platform !== 'ios' ? 'border border-zinc-300 dark:border-zinc-600'
                : 'bg-zinc-200 dark:bg-zinc-800';
          return <li key={step} title={name(i)} className={`h-2 w-3 rounded-sm sm:w-3.5 ${look}`} />;
        })}
      </ol>
      <span className={`min-w-0 truncate text-xs ${MUTED}`}>
        {reached}
        {/* On a phone the stage goes here, leaving the first line to the device. */}
        {attempt.stage && attempt.result !== 'connected' && <span translate="no" className="font-mono text-[11px] sm:hidden"> · {attempt.stage}</span>}
      </span>
    </div>
  );
}

/** The hour and minute an attempt was made, as the report wrote it (its own offset, not the reader's). */
const clock = (time: string) => time.slice(11, 16);

const deviceOf = (attempt: SmartCubeAttempt) => [attempt.os, attempt.browser].filter(Boolean).join(' · ') || '–';
const cubeOf = (attempt: SmartCubeAttempt) => [BRAND_NAMES[attempt.brand] ?? attempt.brand, attempt.model].filter(Boolean).join(' ') || '–';

const ROW = 'grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[3rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.3fr)_8.5rem]';

function AttemptRow({ attempt }: { attempt: SmartCubeAttempt }) {
  const { t } = useT();
  return (
    <li data-ui="Reports.cubeAttempt" className={`${ROW} py-2`}>
      <span translate="no" className="font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-300">{clock(attempt.time)}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {attempt.platform && (
          <span className="inline-flex h-[18px] shrink-0 items-center rounded border border-zinc-300 px-1 text-[10px] font-medium leading-none text-zinc-600 dark:border-zinc-600 dark:text-zinc-300">
            {attempt.platform === 'ios' ? 'iOS app' : 'Web'}
          </span>
        )}
        <span className="min-w-0 truncate text-zinc-800 dark:text-zinc-200">{deviceOf(attempt)}</span>
      </span>
      {/* On a phone the result sits at the first line's end, and the cube and the steps take a line each. */}
      <span className="flex items-center justify-end gap-1.5 sm:order-last sm:justify-start">
        <ResultLabel result={attempt.result} />
        {attempt.stage && attempt.result !== 'connected' && (
          <span translate="no" className={`truncate font-mono text-[11px] max-sm:hidden ${MUTED}`}>{attempt.stage}</span>
        )}
      </span>
      <span translate="no" className="col-start-2 col-end-4 min-w-0 truncate text-[13px] text-zinc-700 sm:col-auto dark:text-zinc-300">
        <span className="sr-only">{t('reports.cube.col.cube')}: </span>{cubeOf(attempt)}
      </span>
      <span className="col-start-2 col-end-4 min-w-0 sm:col-auto"><StepTrack attempt={attempt} /></span>
    </li>
  );
}

function Attempts({ section }: { section: SmartCubeReport }) {
  const { t } = useT();
  const { attempts, attemptsTotal } = section;
  const head = `text-[11px] font-medium ${MUTED}`;
  const rest = attempts.slice(SHOWN);
  const counts = { connected: 0, failed: 0, left: 0 };
  for (const attempt of attempts) counts[attempt.result]++;
  return (
    <section data-ui="Reports.cubeAttempts" className={`${CARD} px-3 py-3 sm:px-4`}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">{t('reports.cube.attempts')}</h3>
        <p className={`text-xs ${MUTED}`}>
          {(['connected', 'failed', 'left'] as const).map((result) => `${t(`reports.cube.result.${result}`)} ${counts[result]}`).join(' · ')}
          {attemptsTotal !== null && ` · ${t('reports.cube.cut', { shown: attempts.length, total: attemptsTotal })}`}
        </p>
      </div>
      <AttemptBar counts={counts} />
      <div className={`${ROW} border-b border-zinc-200 pb-1.5 pt-2 max-sm:hidden dark:border-zinc-800`}>
        <span className={head}>{t('reports.cube.col.time')}</span>
        <span className={head}>{t('reports.cube.col.device')}</span>
        <span className={head}>{t('reports.cube.col.cube')}</span>
        <span className={head}>{t('reports.cube.col.steps')}</span>
        <span className={head}>{t('reports.cube.col.result')}</span>
      </div>
      <ol className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
        {attempts.slice(0, SHOWN).map((attempt, i) => <AttemptRow key={i} attempt={attempt} />)}
      </ol>
      {rest.length > 0 && (
        <details data-ui="Reports.cubeAttemptsMore" className="group border-t border-zinc-200/70 dark:border-zinc-800/70">
          <summary className={`press-dim inline-flex cursor-pointer list-none items-center gap-1 pt-2 text-xs font-medium ${MUTED}`}>
            <ChevronIcon className="size-3.5 transition-transform group-open:rotate-90" />
            {t('reports.cube.more', { count: rest.length })}
          </summary>
          <ol className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
            {rest.map((attempt, i) => <AttemptRow key={i} attempt={attempt} />)}
          </ol>
        </details>
      )}
    </section>
  );
}

/** The attempts' outcomes as one bar: connected, failed, left. */
function AttemptBar({ counts }: { counts: Record<AttemptResult, number> }) {
  const { t } = useT();
  const total = counts.connected + counts.failed + counts.left;
  if (total === 0) return null;
  const parts: { result: AttemptResult; look: string }[] = [
    { result: 'connected', look: ACCENT_BG },
    { result: 'failed', look: 'bg-orange-500 dark:bg-orange-400' },
    { result: 'left', look: 'bg-zinc-300 dark:bg-zinc-600' },
  ];
  return (
    <div role="img" aria-label={parts.map(({ result }) => `${t(`reports.cube.result.${result}`)} ${counts[result]}`).join(', ')}
      className="mb-1 mt-1.5 flex h-2.5 gap-px overflow-hidden rounded-full bg-zinc-200/70 dark:bg-zinc-800">
      {parts.map(({ result, look }) => counts[result] > 0 && (
        <div key={result} title={`${t(`reports.cube.result.${result}`)}: ${counts[result]}`} className={look} style={{ width: `${(counts[result] / total) * 100}%` }} />
      ))}
    </div>
  );
}

function Block({ title, ui, note, children }: { title: string; ui: string; note?: string; children: ReactNode }) {
  return (
    <section data-ui={ui} className={`${CARD} px-4 py-3`}>
      <h3 className="mb-2.5 text-sm font-semibold">{title}</h3>
      {children}
      {note && <p className={`mt-2.5 text-pretty text-xs leading-relaxed ${MUTED}`}>{note}</p>}
    </section>
  );
}

/** The smart cube section of a day's report: tiles, the connecting funnel, breakdowns and attempts. */
export function SmartCubeSection({ section }: { section: SmartCubeReport }) {
  const { t } = useT();
  return (
    <Panel title="Smart cube" icon={<SmartCubeIcon className="size-4" />}>
      <div data-ui="Reports.smartCube" className="space-y-2.5 sm:space-y-3">
        {section.tiles.length > 0 && <Tiles tiles={section.tiles} />}
        {(section.funnel.length > 0 || section.breakdowns.length > 0) && (
          <div className="grid gap-2.5 md:grid-cols-2">
            {section.funnel.length > 0 && (
              <Block title={t('reports.cube.funnel')} ui="Reports.cubeFunnel"><FunnelBands steps={section.funnel} /></Block>
            )}
            {section.breakdowns.map((breakdown, i) => (
              <Block key={i} title={breakdown.title} ui="Reports.cubeBreakdown" note={breakdown.note}>
                <BreakdownBars rows={breakdown.rows} unit={breakdown.unit} />
              </Block>
            ))}
          </div>
        )}
        {section.attempts.length > 0 && <Attempts section={section} />}
        {section.notes.length > 0 && (
          <ul className={`max-w-3xl list-disc space-y-1 px-1 pl-5 text-xs leading-relaxed ${MUTED}`}>
            {section.notes.map((note, i) => <li key={i}>{note}</li>)}
          </ul>
        )}
      </div>
    </Panel>
  );
}
