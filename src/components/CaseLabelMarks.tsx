'use client';

import type { ReactNode } from 'react';
import { labelName, useCaseLabels } from '@/hooks/useCaseLabels';
import type { LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { labelsOf, type CaseLabel, type LabelColor, type LabelGlyph } from '@/lib/case-labels';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { buttonClass, Icon } from './ui';

/** The labels' icons, in the app's line style, simple enough to read at 16 px. */
const GLYPHS: Record<LabelGlyph, ReactNode> = {
  book: <path d="M12 6.5C10 5 7 4.5 2.5 4.5V18c4.5 0 7.5.5 9.5 2 2-1.5 5-2 9.5-2V4.5C17 4.5 14 5 12 6.5zM12 6.5V20" />,
  cap: <path d="M12 4.5 22 9.5 12 14.5 2 9.5zM6 12v4.5c0 1.5 3 3 6 3s6-1.5 6-3V12M22 9.5v6" />,
  steps: <path d="M3 19.5h6.5v-7H16v-7h5" />,
  bookmark: <path d="M18.5 21 12 16.5 5.5 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2z" />,
  flag: <path d="M5 21.5V4c4.5-2.5 8.5 2.5 14.5 0v10.5c-6 2.5-10-2.5-14.5 0" />,
  heart: <path d="M12 20.5C5.5 16 2.5 12.5 2.5 8.8A4.9 4.9 0 0 1 12 6.8a4.9 4.9 0 0 1 9.5 2c0 3.7-3 7.2-9.5 11.7z" />,
  bolt: <path d="M13.5 2.5 4.5 13.5H11l-1 8 9.5-11.5h-6.5z" />,
  eye: <><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.5" /></>,
  target: <><circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="4" /></>,
  flame: <path d="M12.5 2.5c.5 4 6 6.5 6 12a6.5 6.5 0 0 1-13 0c0-2.5 1-4 2.5-5.5.2 1.8.9 2.8 2 3.3-.3-3.8.3-7.3 2.5-9.8z" />,
  gem: <path d="M7 4h10l4.5 5.5L12 20.5 2.5 9.5zM2.5 9.5h19" />,
  alert: <path d="M12 2.8 22.3 21.4H1.7zM12 9.7v2.7M12 16.1v.01" />,
  bulb: <path d="M12 2.2a6.8 6.8 0 0 0-4.1 12.2c.7.6 1.1 1.6 1.1 3.2h6c0-1.6.4-2.6 1.1-3.2A6.8 6.8 0 0 0 12 2.2zM10 21.4h4" />,
  crown: <path d="M4 19.9h16L22 7l-5.5 4.2L12 4.4l-4.5 6.8L2 7z" />,
  moon: <path d="M21.2 14A9.3 9.3 0 1 1 10 2.8 7.3 7.3 0 0 0 21.2 14z" />,
};

// Literal class names, so Tailwind finds them. Each is 3:1 or more on a card in its theme.
const TEXT: Record<LabelColor, string> = {
  violet: 'text-[#7c3aed] dark:text-[#a78bfa]', pink: 'text-[#c026d3] dark:text-[#e879f9]', cyan: 'text-[#0e7490] dark:text-[#22d3ee]',
  brown: 'text-[#8a5a3c] dark:text-[#c49a7c]', gray: 'text-[#64748b] dark:text-[#94a3b8]', olive: 'text-[#6b7a0f] dark:text-[#b9c74a]',
};
/** A colour as a dot to choose. */
export const LABEL_FILL: Record<LabelColor, string> = {
  violet: 'bg-[#7c3aed] dark:bg-[#a78bfa]', pink: 'bg-[#c026d3] dark:bg-[#e879f9]', cyan: 'bg-[#0e7490] dark:bg-[#22d3ee]',
  brown: 'bg-[#8a5a3c] dark:bg-[#c49a7c]', gray: 'bg-[#64748b] dark:bg-[#94a3b8]', olive: 'bg-[#6b7a0f] dark:bg-[#b9c74a]',
};

/** Screen recordings show a name the user typed as stars (analytics-replay.ts). */
export const privately = (...labels: (CaseLabel | null | undefined)[]) => ({ 'data-private': labels.some((label) => label?.kind === 'own') || undefined });

/** A label's icon in its colour, 16 px in a place 20 px tall. */
export function LabelMark({ look }: { look: { color: LabelColor | null; icon: LabelGlyph } }) {
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center h-5 w-4 justify-center ${look.color ? TEXT[look.color] : ''}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" className="size-4">
        {GLYPHS[look.icon]}
      </svg>
    </span>
  );
}

/**
 * The mark of the cases selected without a label, where a label's would be: a
 * dashed frame, as one drawn round things to select them. Not SelectIcon, which
 * is the button beside it that chooses a list's cases.
 */
export function SelectedMark({ className = '' }: { className?: string }) {
  return <Icon className={`size-4 ${className}`}><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M11 3h2M21 11v2M13 21h-2M3 13v-2" /></Icon>;
}

/** Three marks at most, then how many more there are. */
const SHOWN = 3;

/** The labels a case has, as marks in a row as tall as a card's name: a fact, never pressed by itself. Nothing for a 2-look one. */
export function CaseLabelMarks({ labels, caseId }: { labels: readonly CaseLabel[]; caseId: string }) {
  const { t, tn } = useT();
  const its = labelsOf(labels, caseId);
  if (its.length === 0) return null;
  const names = its.map((label) => labelName(label, t)).join(', ');
  const more = its.length - SHOWN;
  return (
    <span data-ui="CaseLabelMarks" role="img" aria-label={names} title={names} {...privately(...its)} className="flex h-5 shrink-0 items-center gap-1">
      {its.slice(0, SHOWN).map((label) => <LabelMark key={label.id} look={label} />)}
      {more > 0 && <span title={tn('labels.more', more)} className="text-[11px] font-medium leading-none tabular-nums text-zinc-500 dark:text-zinc-400">+{more}</span>}
    </span>
  );
}

/** In place of a random practice's cube, with no case under the chosen label: how one is given it. */
export function EmptyLabel({ practice }: { practice: Practice }) {
  const { t } = useT();
  const { chosen } = useCaseLabels(practice);
  if (!chosen) return null;
  return (
    <div data-ui="EmptyLabel" className="mx-auto flex max-w-sm flex-col items-center gap-2 text-center">
      <LabelMark look={chosen} />
      <p {...privately(chosen)} className="max-w-full break-words text-sm font-medium">{t('labels.empty', { name: labelName(chosen, t) })}</p>
      <p className="text-balance text-sm text-zinc-500 dark:text-zinc-400">{t('labels.empty.hint')}</p>
    </div>
  );
}

/** In place of the cards, with none under the label the list shows: that, and a button to choose some. */
export function NoCases({ picking }: { picking: LabelPicking }) {
  const { t } = useT();
  const { chosen } = picking.labels;
  if (!chosen) return null;
  return (
    <div data-ui="NoCases" className="mx-auto flex max-w-sm flex-col items-center gap-2 py-6 text-center">
      <LabelMark look={chosen} />
      <p {...privately(chosen)} className="max-w-full break-words text-sm font-medium">{t('labels.empty', { name: labelName(chosen, t) })}</p>
      <button type="button" data-ui="NoCases.choose" className={`${buttonClass('primary')} mt-2`} onClick={() => { selectionHaptic(); picking.start(chosen.id, 'empty'); }}>
        {t('labels.choose')}
      </button>
    </div>
  );
}

/**
 * What a random practice deals from, at the left end of the row its gear is
 * in (not in the header: it is about what the screen shows, and there it took
 * the logo's room on a phone): the label's mark and name, or that of the cases
 * selected without one (`some`: not every case is). With every case, nothing.
 * A fact, not pressed; a long name is cut.
 */
export function PractisedLabel({ practice, some }: { practice: Practice; some: boolean }) {
  const { t } = useT();
  const { chosen, all } = useCaseLabels(practice);
  if (!chosen && (all || !some)) return null;
  const name = chosen ? labelName(chosen, t) : t('labels.picked');
  return (
    <span data-ui="PractisedLabel" role="img" aria-label={`${t('common.randomPractice')}: ${name}`} title={name} {...privately(chosen)}
      className="flex min-w-0 items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-300">
      {chosen ? <LabelMark look={chosen} /> : <SelectedMark className="shrink-0 text-zinc-500 dark:text-zinc-400" />}
      <span className="truncate">{name}</span>
    </span>
  );
}
