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
      className={`w-full rounded-surface border border-zinc-200 bg-surface-inset text-left dark:border-zinc-800 ${hidden ? 'invisible' : ''}`}>
      <button type="button" data-ui={`${ui}.toggle`} data-own-space aria-expanded={shown} aria-controls={body}
        onClick={(event) => {
          setOpen(!open);
          onOpenChange?.(!open);
          // A press by pointer leaves no focus behind, so Space goes on to a drill's timer as before.
          if (event.detail > 0) event.currentTarget.blur();
        }}
        className={`flex w-full items-center gap-part rounded-surface px-surface text-left ${oneLine ? 'h-row' : 'h-15 sm:h-row'}`}>
        {oneLine ? (
          <span className="flex min-w-0 flex-1 items-center gap-item text-read leading-5">
            <span className="inline-flex shrink-0 items-center gap-pair whitespace-nowrap font-semibold text-body">
              <span className="text-faint">{BOOK_ICON}</span>
              {title}
            </span>
            {summary && <span className={`min-w-0 truncate text-secondary ${summaryHidden}`}>{summary}</span>}
          </span>
        ) : (
          <span className="line-clamp-2 min-w-0 flex-1 text-read leading-5 sm:line-clamp-1">
            <span className="mr-item inline-flex items-center gap-pair align-top font-semibold text-body">
              <span className="text-faint">{BOOK_ICON}</span>
              {title}
            </span>
            {summary && <span className={`text-secondary ${summaryHidden}`}>{keepTerms(summary)}</span>}
          </span>
        )}
        <ChevronIcon className={`size-4 shrink-0 text-faint transition-transform duration-200 motion-reduce:transition-none ${shown ? '-rotate-90' : 'rotate-90'}`} />
      </button>
      <div id={body} data-ui={`${ui}.body`} inert={!shown}
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${shown ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-part px-surface pb-surface text-read leading-6 text-pretty text-secondary [&:lang(ja)]:text-wrap">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
