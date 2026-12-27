'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { labelName } from '@/hooks/useCaseLabels';
import { SELECTED, type LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { AufDisplaySetting } from './AufModeToggle';
import { ShowLabelMenu } from './CaseLabelMenus';
import { CubeTopSetting } from './CubeTopSetting';
import { F2LSlotSetting } from './F2LSlotSetting';
import { LabelPickingBar, PickingGuide } from './LabelPickingBar';
import { SelectIcon } from './SelectIcon';
import { GearIcon, iconButtonClass } from './ui';

/**
 * Right above a list, what changes it: which cases it shows (ShowLabelMenu),
 * beside it which cases that has, where they can be changed, and, behind the
 * gear, how they are drawn (the AUF, the cube's top or F2L's bottom, F2L's
 * slot), opening in place under this row. Prerendered with every case, 32 px
 * tall whatever is shown, so nothing under it moves as the label chosen on
 * this device is read. It scrolls away with the list. While a label's cases
 * are chosen, LabelPickingBar is here instead, and stays in sight.
 */
export function ListTools({ practice, total, picking }: { practice: Practice; total: number; picking: LabelPicking }) {
  const { t } = useT();
  const [display, setDisplay] = useState(false);
  const { target, showsSelected } = picking;
  // The bar's control pressed last goes with it: the menu's button, back in its place, has the focus.
  const was = useRef(target);
  useLayoutEffect(() => {
    if (was.current && !target && document.activeElement === document.body) document.querySelector<HTMLElement>('[data-ui="ShowLabelMenu.button"]')?.focus({ preventScroll: true });
    was.current = target;
  }, [target]);
  if (target) {
    return (
      <>
        <LabelPickingBar key={target} practice={practice} total={total} picking={picking} />
        <PickingGuide picking={picking} className="mb-4! [@media(min-height:40rem)]:hidden" />
      </>
    );
  }
  const { chosen } = picking.labels;
  // What is shown, if its cases can be changed.
  const changes = chosen ? (chosen.kind === 'fixed' ? null : { id: chosen.id, name: labelName(chosen, t) }) : showsSelected ? { id: SELECTED, name: t('labels.picked') } : null;
  const choose = changes && t('labels.chooseFor', { name: changes.name });
  const label = t('labels.display');
  return (
    <div data-ui="ListTools" className="-mt-2 mb-4! space-y-2">
      <div className="flex h-8 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <ShowLabelMenu practice={practice} total={total} picking={picking} />
          {changes && choose && (
            <button type="button" data-ui="ListTools.choose" aria-label={choose} title={choose} onClick={() => { selectionHaptic(); picking.start(changes.id, 'menu'); }} className={iconButtonClass('outline')}>
              <SelectIcon className="size-4" />
            </button>
          )}
        </div>
        <button type="button" data-ui="ListTools.display" aria-expanded={display} aria-label={label} title={label}
          onClick={() => { selectionHaptic(); setDisplay(!display); }} className={iconButtonClass('ghost', display)}>
          <GearIcon />
        </button>
      </div>
      {display && (
        <div data-ui="ListTools.settings" role="group" aria-label={label} className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <AufDisplaySetting practice={practice} />
          <CubeTopSetting practice={practice} />
          {practice === 'f2l' && <F2LSlotSetting />}
        </div>
      )}
    </div>
  );
}
