'use client';

import { useMemo } from 'react';
import { HELP, helpKey, type HelpEntry, type HelpId } from '@/i18n/help';
import { parseHelp, type HelpInline } from '@/lib/help-markup';
import type { Translator } from '@/hooks/useT';

function Inline({ parts }: { parts: HelpInline[] }) {
  return parts.map((part, i) => part.kind === 'bold'
    ? <strong key={i} className="font-semibold text-body">{part.text}</strong>
    : part.kind === 'code'
      ? <code key={i} className="break-all rounded-mark bg-zinc-100 px-pair font-mono text-body dark:bg-zinc-700/60">{part.text}</code>
      : <span key={i}>{part.text}</span>);
}

/** A help text's markup (lib/help-markup.ts) as the (i) shows it. */
export function HelpBody({ text }: { text: string }) {
  const blocks = useMemo(() => parseHelp(text), [text]);
  return (
    <div className="space-y-item">
      {blocks.map((block, i) => block.kind === 'list' ? (
        <ul key={i} className="list-disc space-y-pair pl-area marker:text-faint">
          {block.items.map((item, j) => <li key={j}><Inline parts={item} /></li>)}
        </ul>
      ) : (
        <p key={i}><Inline parts={block.parts} /></p>
      ))}
    </div>
  );
}

/** The text of a help id, with its placeholders filled (or its sample values). */
/** `button`: the samples' timer, started on its round button (a solve's own (i) says how to start). */
export function helpText(t: Translator['t'], id: HelpId, params?: Record<string, string | number>, button = false): string {
  const entry: HelpEntry = HELP[id];
  return t(helpKey(id), { start: t(button ? 'timer.howToStart.button' : 'timer.howToStart'), ...(params ?? entry.sample) });
}

/** The bubble's look, shared by the (i) and the developers' list of help texts. */
export const HELP_BUBBLE = 'px-part py-part text-left text-read font-normal normal-case leading-relaxed tracking-normal text-secondary';
