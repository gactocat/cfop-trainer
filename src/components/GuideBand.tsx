'use client';

import { useId, useState, type ReactNode } from 'react';
import { BOOK_ICON } from './PageIntro';
import { ChevronIcon } from './ui';

/**
 * In Chinese, a term in Latin letters or digits stays on one line with the
 * word after it (15 秒): the space between them does not break, so a line
 * never starts with a counter. Japanese (told by its kana) fills its lines
 * instead (docs/i18n.md).
 */
export const keepTerms = (text: string) => (/[぀-ヿ]/.test(text) ? text : text.replace(/([A-Za-z0-9)%]) (?=[㐀-鿿])/g, '$1\u00a0'));

/**
 * A few words on how something is used, folded into one band: the band says
 * what it is in a line (the book, a title and a summary) and opens in place
 * to `children`. It always starts folded. Hidden, it keeps its place and
 * folds. The drills' guides (DrillGuide) and the smart cube's MAC step use it.
 */
export function GuideBand({ ui, title, summary, keepSummary = false, oneLine = false, hidden = false, phase, onOpenChange, children }: {
  /** Its data-ui mark; its toggle and body are `<ui>.toggle` and `<ui>.body`. */
  ui: string;
  title: string;
  /** What it is in a few words, beside the title (none where the title says it). */
  summary?: string;
  /** The line stays when open. */
  keepSummary?: boolean;
  /** The title and the line on one line at any width, the line cut short where it does not fit (a dialog's narrow band). */
  oneLine?: boolean;
  hidden?: boolean;
  /** The screen's phase, for the browser checks. */
  phase?: string;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (hidden && open) setOpen(false);
  const body = useId();
  const shown = open && !hidden;
  const summaryHidden = shown && !keepSummary ? 'sr-only' : '';
  return (
    <div data-ui={ui} data-phase={phase} aria-hidden={hidden || undefined} inert={hidden}
      className={`w-full rounded-2xl border border-zinc-200 bg-surface-inset text-left dark:border-zinc-800 ${hidden ? 'invisible' : ''}`}>
      <button type="button" data-ui={`${ui}.toggle`} data-own-space aria-expanded={shown} aria-controls={body}
        onClick={(event) => {
          setOpen(!open);
          onOpenChange?.(!open);
          // A press by pointer leaves no focus behind, so Space goes on to a drill's timer as before.
          if (event.detail > 0) event.currentTarget.blur();
        }}
        className={`flex w-full items-center gap-3 rounded-2xl px-3 text-left sm:px-4 ${oneLine ? 'h-12' : 'h-15 sm:h-12'}`}>
        {oneLine ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm leading-5">
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold text-zinc-700 dark:text-zinc-300">
              <span className="text-zinc-500 dark:text-zinc-400">{BOOK_ICON}</span>
              {title}
            </span>
            {summary && <span className={`min-w-0 truncate text-zinc-600 dark:text-zinc-400 ${summaryHidden}`}>{summary}</span>}
          </span>
        ) : (
          <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-5 sm:line-clamp-1">
            <span className="mr-2 inline-flex items-center gap-1.5 align-top font-semibold text-zinc-700 dark:text-zinc-300">
              <span className="text-zinc-500 dark:text-zinc-400">{BOOK_ICON}</span>
              {title}
            </span>
            {summary && <span className={`text-zinc-600 dark:text-zinc-400 ${summaryHidden}`}>{keepTerms(summary)}</span>}
          </span>
        )}
        <ChevronIcon className={`size-4 shrink-0 text-zinc-500 transition-transform duration-200 motion-reduce:transition-none dark:text-zinc-400 ${shown ? '-rotate-90' : 'rotate-90'}`} />
      </button>
      <div id={body} data-ui={`${ui}.body`} inert={!shown}
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${shown ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-3 px-3 pb-3 text-sm leading-6 text-pretty text-zinc-700 [&:lang(ja)]:text-wrap sm:px-4 sm:pb-4 dark:text-zinc-300">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
