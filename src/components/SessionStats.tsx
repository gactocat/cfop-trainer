'use client';

import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import type { PracticeResult } from '@/lib/practice-log';
import { summarizeByCase, summarizeSession } from '@/lib/session-stats';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { Figure, Figures, FIGURE_LABEL } from './Figure';
import { TimerDigits } from './TimerDigits';
import { CARD, GUIDE, LABEL, RECOGNITION_TEXT } from './ui';
import { formatTps } from '@/lib/shown-time';

/**
 * A time in seconds as the result and the solve records show one: a single
 * solve cut to the thousandth, as the result shows it, a mean of several
 * rounded (`over` is how many solves it is over).
 */
const time = (value: number | null, over: number, recog = false) => (value === null ? '-' : `${formatSolveTime(value * 1000, { average: over > 1, recog })}s`);
const moves1 = (value: number | null) => (value === null ? '-' : value.toFixed(1));

// This session as a whole (the mean time in the timer's digits, then mean
// recognition when it was timed, moves and TPS), then case by case:
// recognition and solving (mean, with the best below), moves and TPS, always
// in sight (the session's page, the end of a round). `heading` is left out
// where the page's title says it.
export function SessionStats({ results, heading = true, className = '' }: {
  results: readonly PracticeResult[];
  heading?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const totals = useMemo(() => summarizeSession(results), [results]);
  const rows = useMemo(() => summarizeByCase(results), [results]);
  const withRecognition = rows.some((row) => row.recognition !== null);
  // How many times, only once a case came more than once: where each case
  // came once (a round), every count is 1 and the total is the rows', so
  // neither says anything.
  const showCounts = rows.some((row) => row.count > 1);
  // The columns share the width by fixed parts. Narrower than 390 px those
  // are narrower than the times in them, so there each takes its numbers'
  // width and the case's name the rest (cut where it must be, as elsewhere),
  // without the outer cells' padding.
  const th = 'px-1 py-1 font-medium max-[390px]:first:pl-0 max-[390px]:last:pr-0';
  const td = 'px-1 py-1 max-[390px]:first:pl-0 max-[390px]:last:pr-0';
  const nameColumn = 'text-left max-[390px]:w-full max-[390px]:max-w-0';
  const best = (value: number, recog = false) => (
    <span className="block text-[10px] text-zinc-400 dark:text-zinc-500">{t('trainer.session.best', { value: `${formatSolveTime(value * 1000, { recog })}s` })}</span>
  );
  return (
    <section data-ui="SessionStats" className={`w-full ${CARD} p-4 text-sm ${className}`}>
      {(heading || showCounts) && (
        <h3 className={`mb-3 flex items-baseline gap-2 ${LABEL} ${heading ? 'justify-between' : 'justify-end'}`}>
          {heading && t('trainer.noScramble.session')}
          {showCounts && <span className="normal-case tracking-normal">{t('trainer.session.count', { count: totals.count })}</span>}
        </h3>
      )}
      {totals.count === 0 ? (
        <p className={GUIDE}>{t('trainer.noScramble.empty')}</p>
      ) : (
        <>
          {/* The mean time first and largest, in the digits the timer runs in. */}
          <div data-ui="SessionStats.meanTime" className="flex flex-col items-center">
            <span className={`w-44 max-w-full ${FIGURE_LABEL}`}>{t('trainer.session.meanTime')}</span>
            {totals.meanSeconds === null ? <span className="pt-2 text-lg">-</span> : (
              <span className="flex items-baseline pt-2">
                <TimerDigits ms={totals.meanSeconds * 1000} mean={totals.count > 1} size="md" />
                <span className="ml-1 text-2xl font-semibold leading-none text-zinc-500 dark:text-zinc-400">s</span>
              </span>
            )}
          </div>
          <Figures className="mt-4">
            {totals.meanRecognition && (
              <Figure label={t('trainer.session.meanRecognition')} value={<span className={RECOGNITION_TEXT}>{time(totals.meanRecognition.mean, totals.meanRecognition.count, true)}</span>} />
            )}
            <Figure label={t('trainer.session.meanMoves')} value={moves1(totals.meanMoves)} />
            <Figure label={t('trainer.session.meanTps')} value={formatTps(totals.meanTps)} />
          </Figures>
          <div className="mt-4 border-t border-zinc-100 pt-2 dark:border-zinc-800">
            <table className="w-full table-fixed text-right max-[390px]:table-auto">
              <thead className="text-[11px] text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className={`${th} w-[32%] ${nameColumn}`}>{t('trainer.session.case')}</th>
                  {withRecognition && <th className={`${th} ${RECOGNITION_TEXT}`}>{t('trainer.cube.recognition')}</th>}
                  <th className={th}>{t('trainer.cube.solve')}</th>
                  <th className={th}>{t('trainer.session.moves')}</th>
                  <th className={th}>TPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 font-mono text-xs tabular-nums dark:divide-zinc-800">
                {rows.map((row) => (
                  <tr key={row.caseId} className="align-top">
                    <td className={`${td} ${nameColumn} font-sans`}>
                      <span className="block truncate text-zinc-700 dark:text-zinc-200">{row.name}</span>
                      {showCounts && <span className="text-[10px] text-zinc-400 dark:text-zinc-500">{t('trainer.session.count', { count: row.count })}</span>}
                    </td>
                    {withRecognition && (
                      <td className={`${td} ${RECOGNITION_TEXT}`}>
                        {row.recognition ? <>{time(row.recognition.mean, row.recognition.count, true)}{row.recognition.count > 1 && best(row.recognition.best, true)}</> : '-'}
                      </td>
                    )}
                    <td className={td}>{time(row.solve.mean, row.solve.count)}{row.solve.count > 1 && best(row.solve.best)}</td>
                    <td className={td}>{moves1(row.moves)}</td>
                    <td className={td}>{formatTps(row.tps)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
