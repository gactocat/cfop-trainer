'use client';

import { useId, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { BOOK_ICON } from '../PageIntro';
import { ChevronIcon } from '../ui';

// A drill's few words on how it is used (or how its result reads), folded
// into one band at the top of the screen, the same on every drill: the
// band says what the drill is in a line and opens in place to the steps,
// what is measured, what passes and the way without a smart cube. It always
// starts folded and steps aside during an attempt, keeping its place. Its
// text is `drillGuide.*` in every language (docs/drills.md).

type Params = Record<string, string | number>;

/**
 * A term in Latin letters or digits stays on one line with the CJK word
 * after it (F2L を, 1 拍, 15 秒): the space between them does not break, so
 * a line never starts with a particle or a counter.
 */
const keepTerms = (text: string) => text.replace(/([A-Za-z0-9)%]) (?=[\u3040-\u30ff\u3400-\u9fff])/g, '$1\u00a0');

export interface GuideRow {
  /** A heading (translated) or a figure's name (English in every language). */
  label: string;
  text: string;
  /** The label is a figure's name: never translated by the browser. */
  figure?: boolean;
}

/** A drill's "How to use", as keys: the line, up to three steps, then what is measured, what passes and the way without a cube. */
export interface UseGuide {
  summary: MessageKey;
  steps: readonly MessageKey[];
  measure: MessageKey;
  pass?: MessageKey;
  noCube?: MessageKey;
}

/** The band for a drill's setup screen: its "How to use". */
export function DrillUseGuide({ guide, params, hidden, phase }: { guide: UseGuide; params?: Params; hidden?: boolean; phase?: string }) {
  const { t } = useT();
  const rows: GuideRow[] = [
    { label: t('drillGuide.measure'), text: t(guide.measure, params) },
    ...(guide.pass ? [{ label: t('drillGuide.pass'), text: t(guide.pass, params) }] : []),
    ...(guide.noCube ? [{ label: t('drillGuide.noCube'), text: t(guide.noCube, params) }] : []),
  ];
  return (
    <DrillGuide title={t('drillGuide.use')} summary={t(guide.summary, params)} steps={guide.steps.map((key) => t(key, params))}
      rows={rows} hidden={hidden} phase={phase} />
  );
}

/** The band for a result: what each figure on it means, named as the figures are. */
export function DrillResultGuide({ summary, rows }: { summary: MessageKey; rows: readonly (readonly [figure: string, text: MessageKey])[] }) {
  const { t } = useT();
  return (
    <DrillGuide title={t('drillGuide.result')} summary={t(summary)} keepSummary
      rows={rows.map(([figure, text]) => ({ label: figure, text: t(text), figure: true }))} />
  );
}

/**
 * The band itself: the whole of it the button that opens it (its name the
 * title and the line), the steps numbered and the rows under it once open.
 * Hidden, it keeps its place (so the screen under it does not move as an
 * attempt starts) and folds.
 */
export function DrillGuide({ title, summary, keepSummary = false, steps = [], rows, hidden = false, phase }: {
  title: string;
  summary: string;
  /** The line stays when open (a result's: it names the main figure); a setup's steps say it again. */
  keepSummary?: boolean;
  steps?: readonly string[];
  rows: readonly GuideRow[];
  hidden?: boolean;
  /** The screen's phase, for the browser checks. */
  phase?: string;
}) {
  const [open, setOpen] = useState(false);
  if (hidden && open) setOpen(false);
  const body = useId();
  const shown = open && !hidden;
  // A result's rows are figures' short names: beside their text on a phone too.
  const figures = rows.every((row) => row.figure);
  return (
    <div data-ui="DrillGuide" data-phase={phase} aria-hidden={hidden || undefined} inert={hidden}
      className={`w-full rounded-2xl border border-zinc-200 bg-surface-inset text-left dark:border-zinc-800 ${hidden ? 'invisible' : ''}`}>
      <button type="button" data-ui="DrillGuide.toggle" data-own-space aria-expanded={shown} aria-controls={body}
        onClick={(event) => {
          setOpen(!open);
          // A press by pointer leaves no focus behind, so Space goes on to the drill's timer as before.
          if (event.detail > 0) event.currentTarget.blur();
        }}
        className="flex h-15 w-full items-center gap-3 rounded-2xl px-3 text-left sm:h-12 sm:px-4">
        <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-5 [word-break:auto-phrase] sm:line-clamp-1">
          <span className="mr-2 inline-flex items-center gap-1.5 align-top font-semibold text-zinc-700 dark:text-zinc-300">
            <span className="text-zinc-500 dark:text-zinc-400">{BOOK_ICON}</span>
            {title}
          </span>
          <span className={`text-zinc-600 dark:text-zinc-400 ${shown && !keepSummary ? 'sr-only' : ''}`}>{keepTerms(summary)}</span>
        </span>
        <ChevronIcon className={`size-4 shrink-0 text-zinc-500 transition-transform duration-200 motion-reduce:transition-none dark:text-zinc-400 ${shown ? '-rotate-90' : 'rotate-90'}`} />
      </button>
      <div id={body} data-ui="DrillGuide.body" inert={!shown}
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${shown ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-3 px-3 pb-3 text-sm leading-6 text-pretty text-zinc-700 [word-break:auto-phrase] sm:px-4 sm:pb-4 dark:text-zinc-300">
            {steps.length > 0 && (
              <ol className="space-y-0.5">
                {steps.map((step, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-4 shrink-0 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}.</span>
                    <span className="min-w-0">{keepTerms(step)}</span>
                  </li>
                ))}
              </ol>
            )}
            <dl className={`grid gap-x-4 ${figures ? 'grid-cols-[max-content_minmax(0,1fr)] gap-y-1' : 'grid-cols-1 gap-y-1.5 sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-y-1'}`}>
              {rows.map((row) => (
                <Row key={row.label} row={row} wide={figures} />
              ))}
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ row, wide }: { row: GuideRow; wide: boolean }): ReactNode {
  return (
    <div className={`grid grid-cols-subgrid ${wide ? 'col-span-2' : 'sm:col-span-2'}`}>
      <dt translate={row.figure ? 'no' : undefined} className={`font-medium leading-6 text-zinc-500 dark:text-zinc-400 text-xs sm:text-sm`}>{row.label}</dt>
      <dd className="min-w-0">{keepTerms(row.text)}</dd>
    </div>
  );
}

/** Each drill's "How to use", by the way it is drilled. */
export const USE_GUIDES = {
  lookaheadMetronome: {
    summary: 'drillGuide.lookahead.metronome.summary',
    steps: ['drillGuide.lookahead.metronome.step1', 'drillGuide.lookahead.metronome.step2', 'drillGuide.lookahead.metronome.step3'],
    measure: 'drillGuide.lookahead.metronome.measure',
    pass: 'drillGuide.lookahead.metronome.pass',
  },
  lookaheadFlow: {
    summary: 'drillGuide.lookahead.flow.summary',
    steps: ['drillGuide.lookahead.flow.step1', 'drillGuide.lookahead.flow.step2', 'drillGuide.lookahead.flow.step3'],
    measure: 'drillGuide.lookahead.flow.measure',
  },
  twoSideQuiz: {
    summary: 'drillGuide.twoSide.quiz.summary',
    steps: ['drillGuide.twoSide.quiz.step1', 'drillGuide.twoSide.quiz.step2', 'drillGuide.twoSide.quiz.step3'],
    measure: 'drillGuide.quizMeasure',
  },
  twoSideCube: {
    summary: 'drillGuide.twoSide.cube.summary',
    steps: ['drillGuide.setUp', 'drillGuide.twoSide.quiz.step1', 'drillGuide.twoSide.cube.step3'],
    measure: 'drillGuide.quizMeasure',
    noCube: 'drillGuide.twoSide.noCube',
  },
  crossPlan: {
    summary: 'drillGuide.cross.summary',
    steps: ['drillGuide.cross.step1', 'drillGuide.cross.step2', 'drillGuide.cross.step3'],
    measure: 'drillGuide.cross.measure',
    noCube: 'drillGuide.byHand',
  },
  colourNeutral: {
    summary: 'drillGuide.neutral.summary',
    steps: ['drillGuide.neutral.step1', 'drillGuide.neutral.step2', 'drillGuide.neutral.step3'],
    measure: 'drillGuide.neutral.measure',
    noCube: 'drillGuide.byHand',
  },
  aufPost: {
    summary: 'drillGuide.auf.post.summary',
    steps: ['drillGuide.auf.quiz.step1', 'drillGuide.auf.post.step2', 'drillGuide.auf.quiz.step3'],
    measure: 'drillGuide.quizMeasure',
  },
  aufPre: {
    summary: 'drillGuide.auf.pre.summary',
    steps: ['drillGuide.auf.quiz.step1', 'drillGuide.auf.pre.step2', 'drillGuide.auf.quiz.step3'],
    measure: 'drillGuide.quizMeasure',
  },
  aufCube: {
    summary: 'drillGuide.auf.cube.summary',
    steps: ['drillGuide.setUp', 'drillGuide.auf.cube.step2', 'drillGuide.auf.cube.step3'],
    measure: 'drillGuide.auf.cube.measure',
    pass: 'drillGuide.auf.cube.pass',
    noCube: 'drillGuide.auf.noCube',
  },
  repsCube: {
    summary: 'drillGuide.reps.summary',
    steps: ['drillGuide.reps.step1', 'drillGuide.reps.cube.step2', 'drillGuide.reps.cube.step3'],
    measure: 'drillGuide.reps.cube.measure',
    noCube: 'drillGuide.reps.cube.noCube',
  },
  repsTimer: {
    summary: 'drillGuide.reps.summary',
    steps: ['drillGuide.reps.step1', 'drillGuide.reps.timer.step2', 'drillGuide.reps.timer.step3'],
    measure: 'drillGuide.reps.timer.measure',
  },
  slotsCube: {
    summary: 'drillGuide.slots.summary',
    steps: ['drillGuide.slots.step1', 'drillGuide.slots.cube.step2', 'drillGuide.slots.cube.step3'],
    measure: 'drillGuide.slots.cube.measure',
    noCube: 'drillGuide.slots.cube.noCube',
  },
  slotsTimer: {
    summary: 'drillGuide.slots.summary',
    steps: ['drillGuide.slots.step1', 'drillGuide.slots.timer.step2', 'drillGuide.slots.timer.step3'],
    measure: 'drillGuide.slots.timer.measure',
  },
} satisfies Record<string, UseGuide>;

/** On a large window a guided frame's room at the top holds the band too (globals.css, data-solve-guided). */
export const GUIDED_ROOM = 'large:[--solve-room:calc(13rem+var(--guide-room))] large:[--solve-tail:2.25rem]';
