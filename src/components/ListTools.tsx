'use client';

import { useState } from 'react';
import type { LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { AufDisplaySetting } from './AufModeToggle';
import { ShowLabelMenu } from './CaseLabelMenus';
import { CubeTopSetting } from './CubeTopSetting';
import { F2LSlotSetting } from './F2LSlotSetting';
import { GearIcon, iconButtonClass } from './ui';

/**
 * Right above a list, what changes it: which cases it shows (ShowLabelMenu)
 * and, behind the gear, how they are drawn (the AUF, the cube's top or F2L's
 * bottom, F2L's slot), opening in place under this row. Prerendered with every
 * case, 32 px tall whatever is shown, so nothing under it moves as the label
 * chosen on this device is read. It scrolls away with the list.
 */
export function ListTools({ practice, total, picking }: { practice: Practice; total: number; picking: LabelPicking }) {
  const { t } = useT();
  const [display, setDisplay] = useState(false);
  const label = t('labels.display');
  return (
    <div data-ui="ListTools" className="-mt-2 mb-4! space-y-2">
      <div className="flex h-8 items-center justify-between gap-3">
        <ShowLabelMenu practice={practice} total={total} picking={picking} />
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
