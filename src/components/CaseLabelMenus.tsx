'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { labelName, useCaseLabels, type CaseLabels } from '@/hooks/useCaseLabels';
import { placeMenu, useDismiss } from '@/hooks/useFloating';
import { SELECTED, type LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { labelSort, labelsOf, type CaseLabel, type LabelSort } from '@/lib/case-labels';
import { ALL_CASES } from '@/lib/case-view-store';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { CaseLabelDialog } from './CaseLabelDialog';
import { CaseLabelMarks, LabelMark, privately } from './CaseLabelMarks';
import { SelectIcon } from './SelectIcon';
import { buttonClass, EditIcon, Icon, iconButtonClass } from './ui';

const PlusIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="M12 5v14M5 12h14" /></Icon>;
const DownIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="m6 9 6 6 6-6" /></Icon>;
/** Labels in general: a tag. */
const TagIcon = ({ className = 'size-4' }: { className?: string }) => (
  <Icon className={className}><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2.5 12.5v-10h10l8.1 8.1a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></Icon>
);

const ROW = 'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-zinc-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 pointer-coarse:min-h-11 dark:hover:bg-zinc-800';
const NAME = 'min-w-0 flex-1 break-words leading-5';
const RULE = 'mx-2.5 my-1 h-px bg-zinc-200 dark:bg-zinc-800';

/**
 * A menu by the button that opens it, fixed to the window: it stays while
 * its rows are pressed, follows the button as the page scrolls, and closes on
 * a press outside (which does only that), Escape, or with the button out of
 * sight. Opened from the keyboard it starts on the row that is on; the arrow
 * keys move between the rows, Tab stays inside, and closed it gives the focus
 * back to its button.
 */
function useMenu() {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<'pointer' | 'keys' | null>(null);
  const hide = useCallback(() => setOpen(null), []);
  const close = () => { hide(); button.current?.focus({ preventScroll: true }); };
  const place = useCallback(() => { if (panel.current && button.current) placeMenu(panel.current, button.current); }, []);
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    place();
    const row = open === 'keys' ? panel.current.querySelector<HTMLElement>('[aria-checked="true"]') ?? panel.current.querySelector<HTMLElement>('button') : null;
    (row ?? panel.current).focus({ preventScroll: row === null });
  }, [open, place]);
  useDismiss(open !== null, [button, panel], button, hide, () => true, false);
  useEffect(() => {
    if (!open) return;
    const onScroll = (event: Event) => {
      if (!button.current || panel.current?.contains(event.target as Node)) return;
      const { top, bottom } = button.current.getBoundingClientRect();
      if (bottom < 0 || top > window.innerHeight) hide();
      else place();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [open, hide, place]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Tab: event.shiftKey ? -1 : 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    // Tab also stops at a row's pencil.
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(event.key === 'Tab' ? 'button' : 'button[data-row]')];
    // From a row's pencil the arrows go on from its row.
    const active = document.activeElement as HTMLElement | null;
    const at = Math.max(stops.indexOf(active!), stops.indexOf(active?.previousElementSibling as HTMLElement));
    stops[at < 0 && step < 0 ? stops.length - 1 : (at + step + stops.length) % stops.length]?.focus();
  };
  const menu = (label: string, name: string, children: ReactNode) => open && createPortal(
    <div ref={panel} role="dialog" aria-label={label} tabIndex={-1} data-ui={name} onKeyDown={onKeyDown} style={{ left: 0, top: 0, visibility: 'hidden' }}
      className="fixed z-[70] w-[min(18rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-xl border border-zinc-200 bg-white p-1 text-zinc-900 shadow-xl outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
      {children}
    </div>,
    document.body,
  );
  return {
    button, close, menu, open: open !== null,
    // A click without a pointer (Enter, Space, a screen reader's) has no detail.
    toggle: (event: MouseEvent) => setOpen(open ? null : event.detail === 0 ? 'keys' : 'pointer'),
  };
}

/** A box ticked or empty, as a card's while a label's cases are chosen. */
function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded border ${on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-400 dark:border-zinc-600'}`}>
      {on && <Icon className="size-3.5"><path strokeWidth="3" d="M19 7 10 17l-5-5" /></Icon>}
    </span>
  );
}

/** The labels as boxes to tick for a case, saved at once. Last, a new label for it. */
function TickRows({ practice, labels, caseId, onNew }: { practice: Practice; labels: CaseLabels; caseId: string; onNew: () => void }) {
  const { t } = useT();
  const row = (label: CaseLabel) => {
    const on = label.ids.includes(caseId);
    const press = () => {
      selectionHaptic();
      labels.put(label.id, [caseId], !on);
      track('case_label_changed', { practice, label: labelSort(label) as Exclude<LabelSort, '2look'>, change: on ? 'removed' : 'added', cases: 1, from: 'case' });
    };
    return (
      <button key={label.id} type="button" role="checkbox" aria-checked={on} data-row data-label={label.id} className={ROW} onClick={press}>
        <span className="flex w-5 shrink-0 justify-center"><LabelMark look={label} /></span>
        <span {...privately(label)} className={NAME}>{labelName(label, t)}</span>
        <Tick on={on} />
      </button>
    );
  };
  const own = labels.labels.filter((label) => label.kind === 'own');
  return (
    <>
      {labels.labels.filter((label) => label.kind === 'status').map(row)}
      <div className={RULE} />
      {own.map(row)}
      {own.length > 0 && <div className={RULE} />}
      <NewRow onNew={onNew} />
    </>
  );
}
function NewRow({ onNew }: { onNew: () => void }) {
  const { t } = useT();
  return (
    <button type="button" data-row data-ui="CaseLabelMenu.new" onClick={onNew} className={ROW}>
      <span className="flex w-5 shrink-0 justify-center text-zinc-500 dark:text-zinc-400"><PlusIcon /></span>
      <span className={NAME}>{t('labels.new')}</span>
    </button>
  );
}

/** On a case's page: the marks of the labels it has, or Add label, opening the labels to give it. */
export function CaseLabelButton({ practice, caseId, name }: { practice: Practice; caseId: string; name: string }) {
  const { t } = useT();
  const labels = useCaseLabels(practice);
  const { button, open, close, toggle, menu } = useMenu();
  const [creating, setCreating] = useState(false);
  const its = labelsOf(labels.labels, caseId);
  const title = t('labels.ofCase', { name });
  return (
    <>
      <button ref={button} type="button" data-ui="CaseLabelButton" aria-haspopup="dialog" aria-expanded={open} onClick={toggle} {...privately(...its)}
        aria-label={its.length > 0 ? `${title}: ${its.map((label) => labelName(label, t)).join(', ')}` : t('labels.add')} className={buttonClass('secondary', 'sm')}>
        {its.length > 0 ? <CaseLabelMarks labels={labels.labels} caseId={caseId} /> : <><TagIcon className="size-3.5" />{t('labels.add')}</>}
        <DownIcon className="-mr-1 size-3.5 text-zinc-500 dark:text-zinc-400" />
      </button>
      {menu(title, 'CaseLabelMenu', <TickRows practice={practice} labels={labels} caseId={caseId} onNew={() => { close(); setCreating(true); }} />)}
      {creating && <CaseLabelDialog labels={labels} cases={[caseId]} getsIt={t('labels.caseGets', { name })} practice={practice} onClose={() => setCreating(false)} />}
    </>
  );
}

/**
 * What the list shows, as a menu right above it: every case, a label's, or,
 * for those who have some, the cases selected without one. A row's pencil
 * chooses its cases in the list (LabelPicking); a new label's are chosen as
 * soon as it is made. The button has the mark of what is shown, or a tag, its
 * name, cut where it is too long for the row, and how many cases it has, and
 * stands out while those are not every case.
 */
export function ShowLabelMenu({ practice, total, picking }: { practice: Practice; total: number; picking: LabelPicking }) {
  const { t } = useT();
  const { button, open, close, toggle, menu } = useMenu();
  const [creating, setCreating] = useState(false);
  const { labels, selected, hasSelected, showsSelected, target } = picking;
  const { chosen } = labels;
  const now = chosen ? labelName(chosen, t) : showsSelected ? t('labels.picked') : t('labels.all');
  const row = (view: string, on: boolean, name: string, count: number, mark: ReactNode, label?: CaseLabel) => {
    const show = () => {
      if (!on) {
        selectionHaptic();
        track('case_label_chosen', { practice, label: label ? labelSort(label) : view === ALL_CASES ? 'all' : 'selected', cases: count });
      }
      // The one whose cases are being chosen: nothing to change.
      if (!on || target === null) picking.show(view);
      close();
    };
    const choose = t('labels.chooseFor', { name });
    return (
      <div key={view} className="flex items-center" {...privately(label)}>
        <button type="button" role="radio" aria-checked={on} data-row data-label={view} onClick={show} className={`${ROW} ${on ? 'bg-zinc-100 font-semibold dark:bg-zinc-800' : ''}`}>
          <span className="flex w-5 shrink-0 justify-center">{mark}</span>
          <span className={NAME}>{name}</span>
          <span className="text-xs font-normal tabular-nums text-zinc-500 dark:text-zinc-400">{count}</span>
        </button>
        {view === ALL_CASES || label?.kind === 'fixed' ? <span className="size-8 shrink-0" /> /* A pencil's place, so the counts are in one column. */ : (
          <button type="button" data-ui="ShowLabelMenu.choose" data-choose={view} aria-label={choose} title={choose} onClick={() => { selectionHaptic(); close(); picking.start(view, 'menu'); }} className={iconButtonClass()}>
            <EditIcon />
          </button>
        )}
      </div>
    );
  };
  const count = chosen ? chosen.ids.length : showsSelected ? picking.checked.size : total;
  const title = `${t('labels.show')}: ${now}`;
  // Not every case is shown: it looks so, and is read as "2 of 57 cases".
  const narrowed = count < total;
  const muted = 'size-4 text-zinc-500 dark:text-zinc-400', onButton = narrowed ? 'text-zinc-600 dark:text-zinc-300' : 'text-zinc-500 dark:text-zinc-400';
  return (
    <>
      <button ref={button} type="button" data-ui="ShowLabelMenu.button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${title}, ${narrowed ? t('labels.count', { count, total }) : count}`} title={title} onClick={toggle} {...privately(chosen)}
        className={`${buttonClass(narrowed ? 'narrowed' : 'secondary')} min-w-0 shrink! px-3!`}>
        {chosen ? <LabelMark look={chosen} /> : showsSelected ? <SelectIcon className={`size-4 ${onButton}`} /> : <TagIcon className={`size-4 ${onButton}`} />}
        <span className="min-w-0 truncate">{now}</span>
        <span className={`shrink-0 text-xs font-normal tabular-nums ${onButton}`}>{count}</span>
        <DownIcon className={`-mr-1 size-3.5 shrink-0 ${onButton}`} />
      </button>
      {menu(t('labels.show'), 'ShowLabelMenu', (
        <>
          <div role="radiogroup" aria-label={t('labels.show')}>
            {row(ALL_CASES, !chosen && !showsSelected, t('labels.all'), total, null)}
            <div className={RULE} />
            {labels.labels.map((label) => row(label.id, chosen?.id === label.id, labelName(label, t), label.ids.length, <LabelMark look={label} />, label))}
            {hasSelected && <div className={RULE} />}
            {hasSelected && row(SELECTED, showsSelected, t('labels.picked'), selected.size, <SelectIcon className={muted} />)}
          </div>
          <div className={RULE} />
          <NewRow onNew={() => { close(); setCreating(true); }} />
        </>
      ))}
      {creating && <CaseLabelDialog labels={labels} cases={[]} practice={practice} onCreated={(id) => picking.start(id, 'new')} onClose={() => setCreating(false)} />}
    </>
  );
}
