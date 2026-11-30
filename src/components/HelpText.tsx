'use client';

import { useMemo } from 'react';
import { HELP, helpKey, type HelpEntry, type HelpId } from '@/i18n/help';
import { parseHelp, type HelpInline } from '@/lib/help-markup';
import type { Translator } from '@/hooks/useT';

function Inline({ parts }: { parts: HelpInline[] }) {
  return parts.map((part, i) => part.kind === 'bold'
    ? <strong key={i} className="font-semibold text-zinc-900 dark:text-zinc-50">{part.text}</strong>
    : part.kind === 'code'
      ? <code key={i} className="break-all rounded bg-zinc-100 px-1 font-mono text-[0.95em] text-zinc-800 dark:bg-zinc-700/60 dark:text-zinc-100">{part.text}</code>
      : <span key={i}>{part.text}</span>);
}

/** A help text's markup (lib/help-markup.ts) as the (i) shows it. */
export function HelpBody({ text }: { text: string }) {
  const blocks = useMemo(() => parseHelp(text), [text]);
  return (
    <div className="space-y-1.5">
      {blocks.map((block, i) => block.kind === 'list' ? (
        <ul key={i} className="list-disc space-y-0.5 pl-4 marker:text-zinc-400 dark:marker:text-zinc-500">
          {block.items.map((item, j) => <li key={j}><Inline parts={item} /></li>)}
        </ul>
      ) : (
        <p key={i}><Inline parts={block.parts} /></p>
      ))}
    </div>
  );
}

/** The text of a help id, with its placeholders filled (or its sample values). */
export function helpText(t: Translator['t'], id: HelpId, params?: Record<string, string | number>): string {
  const entry: HelpEntry = HELP[id];
  return t(helpKey(id), params ?? entry.sample);
}

/** The bubble's look, shared by the (i) and the developers' list of help texts. */
export const HELP_BUBBLE = 'rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-zinc-600 shadow-lg dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300';
