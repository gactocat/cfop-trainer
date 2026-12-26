'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCaseSets, type CaseSets } from '@/hooks/useCaseSets';
import { placeFloating, useDismiss } from '@/hooks/useFloating';
import { useSetWords } from '@/hooks/useSetWords';
import type { CaseSet } from '@/lib/case-sets';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { CaseSetDialog } from './CaseSetDialog';
import { CaseSetMarks, SetMark } from './CaseSetMarks';
import { buttonClass, EditIcon, Icon, iconButtonClass } from './ui';

const PlusIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="M12 5v14M5 12h14" /></Icon>;
export const DownIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="m6 9 6 6 6-6" /></Icon>;

const ROW = 'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-zinc-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 pointer-coarse:min-h-11 dark:hover:bg-zinc-800';
const NAME = 'min-w-0 flex-1 break-words leading-5';
const RULE = 'mx-2.5 my-1 h-px bg-zinc-200 dark:bg-zinc-800';

/**
 * A menu under the button that opens it, fixed to the window (as an (i)'s
 * bubble): it stays while its rows are pressed, follows the button as the page
 * scrolls, and closes on a press outside (which does only that), Escape, or
 * with the button out of sight.
 */
function useMenu() {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const hide = useCallback(() => setOpen(false), []);
  useLayoutEffect(() => {
    if (!open || !panel.current || !button.current) return;
    placeFloating(panel.current, button.current);
    panel.current.focus({ preventScroll: true });
  }, [open]);
  useDismiss(open, [button, panel], button, hide, () => true, false);
  useEffect(() => {
    if (!open) return;
    const onScroll = (event: Event) => {
      if (!panel.current || !button.current || panel.current.contains(event.target as Node)) return;
      const { top, bottom } = button.current.getBoundingClientRect();
      if (bottom < 0 || top > window.innerHeight) hide();
      else placeFloating(panel.current, button.current);
    };
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [open, hide]);
  const menu = (label: string, name: string, children: ReactNode) => open && createPortal(
    <div ref={panel} role="dialog" aria-label={label} tabIndex={-1} data-ui={name} style={{ left: 0, top: 0, visibility: 'hidden' }}
      className="fixed z-[70] max-h-[min(26rem,calc(100dvh-5rem))] w-[min(18rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-xl border border-zinc-200 bg-white p-1 text-zinc-900 shadow-xl outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
      {children}
    </div>,
    document.body,
  );
  return { button, open, hide, toggle: () => setOpen((value) => !value), menu };
}

/** A box ticked, half ticked (some of the cases) or empty, as a card's while selecting. */
function Tick({ state }: { state: boolean | 'mixed' }) {
  return (
    <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded border ${state ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-400 dark:border-zinc-600'}`}>
      {state && <Icon className="size-3.5"><path strokeWidth="3" d={state === 'mixed' ? 'M6 12h12' : 'M19 7 10 17l-5-5'} /></Icon>}
    </span>
  );
}

/** The sets as boxes to tick for some cases: ticked with all of them in it, and saved at once. Last, a new set with them in it. */
function TickRows({ sets, cases, onPut, onNew }: { sets: CaseSets; cases: readonly string[]; onPut?: () => void; onNew: () => void }) {
  const { t, setName } = useSetWords();
  const stateOf = (set: CaseSet) => {
    const within = cases.filter((id) => set.ids.includes(id)).length;
    return within === 0 ? false : within === cases.length ? true : 'mixed';
  };
  const row = (set: CaseSet) => {
    const state = stateOf(set);
    return (
      <button key={set.id} type="button" role="checkbox" aria-checked={state} data-set={set.id} className={ROW}
        onClick={() => { selectionHaptic(); sets.put(set.id, cases, state !== true); onPut?.(); }}>
        <span className="flex w-5 shrink-0 justify-center"><SetMark look={set} /></span>
        <span className={NAME}>{setName(set)}</span>
        <Tick state={state} />
      </button>
    );
  };
  const own = sets.sets.filter((set) => set.kind === 'own');
  return (
    <>
      {sets.sets.filter((set) => set.kind === 'status').map(row)}
      <div className={RULE} />
      {own.map(row)}
      {own.length > 0 && <div className={RULE} />}
      <NewRow onNew={onNew} label={t('sets.new')} />
    </>
  );
}
const NewRow = ({ onNew, label }: { onNew: () => void; label: string }) => (
  <button type="button" data-ui="CaseSetMenu.new" onClick={onNew} className={ROW}>
    <span className="flex w-5 shrink-0 justify-center text-zinc-500 dark:text-zinc-400"><PlusIcon /></span>
    <span className={NAME}>{label}</span>
  </button>
);

/** On a case's page: the marks of the sets it is in, or Add, opening the sets to put it in. */
export function CaseSetButton({ practice, caseId, name }: { practice: Practice; caseId: string; name: string }) {
  const { t, setName } = useSetWords();
  const sets = useCaseSets(practice);
  const { button, open, hide, toggle, menu } = useMenu();
  const [creating, setCreating] = useState(false);
  const its = sets.sets.filter((set) => set.kind !== 'fixed' && set.ids.includes(caseId));
  const label = t('sets.ofCase', { name });
  return (
    <>
      <button ref={button} type="button" data-ui="CaseSetButton" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}
        aria-label={its.length > 0 ? `${label}: ${its.map(setName).join(', ')}` : t('sets.add')} className={buttonClass('secondary', 'sm')}>
        {its.length > 0 ? <CaseSetMarks sets={sets.sets} caseId={caseId} /> : <><PlusIcon className="size-3.5" />{t('sets.add')}</>}
        <DownIcon className="-mr-1 size-3.5 text-zinc-500 dark:text-zinc-400" />
      </button>
      {menu(label, 'CaseSetMenu', <TickRows sets={sets} cases={[caseId]} onNew={() => { hide(); setCreating(true); }} />)}
      {creating && <CaseSetDialog sets={sets} cases={[caseId]} holds={t('sets.holdsCase', { name })} practice={practice} onClose={() => setCreating(false)} />}
    </>
  );
}

/** While selecting: the ticked cases put in a set, or taken out of it, all at once. */
export function PutInSetButton({ practice, cases, onFiled }: { practice: Practice; cases: readonly string[]; onFiled: () => void }) {
  const { t, tn } = useSetWords();
  const sets = useCaseSets(practice);
  const { button, open, hide, toggle, menu } = useMenu();
  const [creating, setCreating] = useState(false);
  const title = tn('sets.putTitle', cases.length);
  return (
    <>
      <button ref={button} type="button" data-ui="PutInSetButton" aria-haspopup="dialog" aria-expanded={open} disabled={cases.length === 0}
        onClick={toggle} className={buttonClass('secondary')}>
        {t('sets.put')}
        <DownIcon className="-mr-1.5 size-4 text-zinc-500 dark:text-zinc-400" />
      </button>
      {menu(title, 'PutInSetMenu', (
        <>
          <p className="px-2.5 pt-1.5 pb-1 text-xs text-zinc-500 dark:text-zinc-400">{title}</p>
          <TickRows sets={sets} cases={cases} onPut={onFiled} onNew={() => { hide(); setCreating(true); }} />
        </>
      ))}
      {creating && <CaseSetDialog sets={sets} cases={cases} holds={tn('sets.holds', cases.length)} practice={practice} onCreated={onFiled} onClose={() => setCreating(false)} />}
    </>
  );
}

/**
 * What the list shows, as a menu: every case, the cases picked by hand (once
 * some are left out), and the sets; an own set's pencil edits it, and the
 * last row makes one. In the header (`trigger` header: the chosen one's mark,
 * and its name where there is room), or at the end of the chips (`trigger`
 * chips), where every set is in reach without scrolling them.
 */
export function ShowSetMenu({ practice, total, picked, trigger }: { practice: Practice; total: number; picked: number; trigger: 'header' | 'chips' }) {
  const { t, setName } = useSetWords();
  const sets = useCaseSets(practice);
  const { button, open, hide, toggle, menu } = useMenu();
  const [dialog, setDialog] = useState<'new' | CaseSet | null>(null);
  const radios = useId();
  const byHand = picked < total;
  const { chosen } = sets;
  const showsAll = !chosen && (sets.all || !byHand);
  const now = chosen ? setName(chosen) : showsAll ? t('sets.all') : t('sets.picked');
  const row = (key: string, on: boolean, mark: ReactNode, name: string, count: number, view: string | null, edited?: CaseSet) => (
    <div key={key} className="flex items-center">
      <button type="button" role="radio" name={radios} aria-checked={on} data-set={key} onClick={() => { if (!on) selectionHaptic(); sets.choose(view); hide(); }}
        className={`${ROW} ${on ? 'bg-zinc-100 font-semibold dark:bg-zinc-800' : ''}`}>
        <span className="flex w-5 shrink-0 justify-center">{mark}</span>
        <span className={NAME}>{name}</span>
        <span className="text-xs font-normal tabular-nums text-zinc-500 dark:text-zinc-400">{count}</span>
      </button>
      {edited && (
        <button type="button" data-ui="ShowSetMenu.edit" aria-label={t('sets.edit', { name })} title={t('sets.edit', { name })}
          onClick={() => { hide(); setDialog(edited); }} className={iconButtonClass()}>
          <EditIcon />
        </button>
      )}
      {/* An own set's row is shorter by its pencil: the others keep its place, so the counts are in one column. */}
      {!edited && hasOwn && <span className="size-8 shrink-0" />}
    </div>
  );
  const hasOwn = sets.sets.some((set) => set.kind === 'own');
  const label = trigger === 'header' ? `${t('sets.show')}: ${now}` : t('sets.manage');
  return (
    <>
      <button ref={button} type="button" data-ui="ShowSetMenu.button" aria-haspopup="dialog" aria-expanded={open} aria-label={label} title={label} onClick={toggle}
        className={trigger === 'chips' ? iconButtonClass('outline') : `${buttonClass('secondary')} px-2 sm:px-3`}>
        {trigger === 'chips' ? <SetsIcon /> : (
          <>
            {chosen ? <SetMark look={chosen} /> : <SetsIcon className="text-zinc-500 dark:text-zinc-400" />}
            <span className="hidden max-w-40 truncate sm:inline">{now}</span>
            {/* Not on the narrowest phones, where the list's title needs the room. */}
            <DownIcon className="-mr-0.5 size-3.5 text-zinc-500 max-[359px]:hidden dark:text-zinc-400" />
          </>
        )}
      </button>
      {menu(t('sets.show'), 'ShowSetMenu', (
        <div role="radiogroup" aria-label={t('sets.show')}>
          {row('all', showsAll, null, t('sets.all'), total, byHand ? 'all' : null)}
          {byHand && row('picked', !chosen && !showsAll, null, t('sets.picked'), picked, null)}
          <div className={RULE} />
          {sets.sets.map((set) => row(set.id, chosen?.id === set.id, <SetMark look={set} />, setName(set), set.ids.length, set.id, set.kind === 'own' ? set : undefined))}
          <div className={RULE} />
          <NewRow onNew={() => { hide(); setDialog('new'); }} label={t('sets.new')} />
        </div>
      ))}
      {dialog && <CaseSetDialog sets={sets} set={dialog === 'new' ? undefined : dialog} cases={[]} practice={practice} onClose={() => setDialog(null)} />}
    </>
  );
}

/** Cards in a stack: the sets. */
const SetsIcon = ({ className = '' }: { className?: string }) => <Icon className={`size-4 ${className}`}><rect x="3" y="10" width="18" height="11" rx="2" /><path d="M5.5 6.5h13M8 3h8" /></Icon>;
