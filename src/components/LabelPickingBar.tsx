'use client';

import { useEffect, useRef, useState } from 'react';
import { labelName } from '@/hooks/useCaseLabels';
import type { LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { CaseLabelDialog } from './CaseLabelDialog';
import { LabelMark, privately } from './CaseLabelMarks';
import { SelectIcon } from './SelectIcon';
import { buttonClass, EditIcon, Icon, iconButtonClass } from './ui';

const UndoIcon = () => <Icon className="size-4"><path d="M8.5 4 3.5 9l5 5M3.5 9H15a5.5 5.5 0 0 1 0 11h-4" /></Icon>;

/** What the boxes are for. */
export function PickingGuide({ picking, className }: { picking: LabelPicking; className: string }) {
  const { t } = useT();
  return <p data-ui="LabelPickingBar.guide" className={`text-sm leading-5 text-zinc-600 dark:text-zinc-300 ${className}`}>{t(picking.labels.chosen ? 'labels.guide' : 'labels.guide.selected')}</p>;
}

/**
 * In the label menu's place while a label's cases are chosen: whose they are
 * (its mark and name where the menu's button had them; an own label's pencil:
 * its name, look and deletion), how many, all or none (one press takes that
 * back) and Done. Two rows on a phone, one from sm. Stuck under the header, its
 * controls in the same place as at the page's top, so nothing jumps as the list
 * scrolls. It takes the focus as it opens, so a screen reader says what the
 * boxes are for; ListTools gives it to the menu's button at the end.
 */
export function LabelPickingBar({ practice, total, picking }: { practice: Practice; total: number; picking: LabelPicking }) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { bar.current?.focus({ preventScroll: true }); }, []);
  const { chosen } = picking.labels;
  const name = chosen ? labelName(chosen, t) : t('labels.picked');
  const edit = `${t('labels.edit')}: ${name}`;
  const count = picking.checked.size;
  return (
    // The page's colour behind it hides the cards passing at its corners and in the gap over it.
    <div data-ui="LabelPickingBar" className="sticky top-[calc(var(--app-header)+env(safe-area-inset-top))] z-[5] -mx-1 -mt-6 mb-4! bg-zinc-50 px-1 pt-2 dark:bg-zinc-950">
      <div ref={bar} tabIndex={-1} role="group" aria-label={t('labels.chooseFor', { name })}
        className="rounded-xl border border-zinc-400 bg-surface px-3 py-[7px] shadow-md outline-none max-[359px]:px-2 dark:border-zinc-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:flex-nowrap">
          <div className="order-1 flex min-h-8 min-w-0 flex-1 items-center gap-1.5 sm:flex-initial">
            {chosen ? <LabelMark look={chosen} /> : <SelectIcon className="size-4 shrink-0 text-zinc-500 dark:text-zinc-400" />}
            <span {...privately(chosen)} title={name} className="min-w-0 truncate text-sm font-semibold sm:max-w-64">{name}</span>
            {/* Right by the name, before the count: it changes the name and look, not the cases. */}
            {chosen?.kind === 'own' && (
              <button type="button" data-ui="LabelPickingBar.edit" aria-label={edit} title={edit} onClick={() => setEditing(true)} className={iconButtonClass('outline')}><EditIcon /></button>
            )}
            <span className="ml-0.5 shrink-0 text-sm tabular-nums text-zinc-500 dark:text-zinc-400">
              <span aria-hidden title={t('labels.count', { count, total })}>{count}/{total}</span>
              <span role="status" className="sr-only">{t('labels.count', { count, total })}</span>
            </span>
          </div>
          <button type="button" data-ui="LabelPickingBar.done" onClick={picking.stop} className={`${buttonClass('primary')} order-2 sm:order-3 sm:ml-auto`}>{t('common.done')}</button>
          <div className="order-3 flex w-full items-center gap-2 sm:order-2 sm:w-auto">
            <button type="button" data-ui="LabelPickingBar.all" onClick={() => { selectionHaptic(); picking.all(); }} className={buttonClass('secondary')}>{t('labels.selectAll')}</button>
            <button type="button" data-ui="LabelPickingBar.none" onClick={() => { selectionHaptic(); picking.none(); }} className={buttonClass('secondary')}>{t('labels.deselectAll')}</button>
            {/* Its place is kept, so nothing moves as it comes. On the narrowest phones its icon alone. */}
            <button type="button" data-ui="LabelPickingBar.undo" title={t('labels.undo')} onClick={() => { selectionHaptic(); bar.current?.focus({ preventScroll: true }); picking.undo?.(); }} className={`${buttonClass('secondary')} ${picking.undo ? '' : 'invisible'}`}>
              <UndoIcon />
              <span className="max-[359px]:sr-only">{t('labels.undo')}</span>
            </button>
          </div>
        </div>
        {/* In sight all the way down, but not on a low window, where the cards need the room (ListTools has it there). */}
        <PickingGuide picking={picking} className="mt-1.5 [@media(max-height:39.99rem)]:hidden" />
      </div>
      {editing && chosen && <CaseLabelDialog labels={picking.labels} label={chosen} cases={[]} practice={practice} onDeleted={picking.removed} onClose={() => setEditing(false)} />}
    </div>
  );
}
