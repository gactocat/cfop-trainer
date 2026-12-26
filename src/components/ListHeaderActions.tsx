'use client';

import Link from '@/components/LocaleLink';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import { useSetsPrototype } from '@/hooks/useSetWords';
import { useT } from '@/hooks/useT';
import type { CaseSelection } from '@/hooks/useCaseSelection';
import { HEADER_ACTIONS_ID, HEADER_TOOLBAR_ID } from '@/lib/header-slots';
import { randomPracticePath } from '@/lib/practice-pages';
import type { Practice } from '@/types/practice';
import { AufDisplaySetting } from './AufModeToggle';
import { CubeTopSetting } from './CubeTopSetting';
import { F2LSlotSetting } from './F2LSlotSetting';
import type { HelpId } from '@/i18n/help';
import { PutInSetButton, ShowSetMenu } from './CaseSetMenus';
import { InfoTip } from './InfoTip';
import { SelectIcon } from './SelectIcon';
import { StripPortal, useSideStrip } from './SideStrip';
import { ShuffleIcon } from './ShuffleIcon';
import { buttonClass, groupedIconButtonClass, iconButtonClass, primaryIconButtonClass } from './ui';
import { selectionHaptic } from '@/lib/haptics';


// A list page's controls, in the app header: the page's (i) after its
// title, then Select (an icon, with the number of cases shown when some are
// left out) and Random (the selected cases at random; "Random" in either
// language, apart from a case's own practice). While selecting, the
// selection's tools and the list's display (AUF, the cube's top or F2L's
// bottom, F2L's slot) take a second header row, so
// they stay in reach down a long list. Random is a page of its own. With
// iPhone Duo's side strip, Select goes in the strip's lower group.
export function ListHeaderActions<Id extends string>({
  practice, info, total, selection, selectionMode, onSelectionModeChange, onFiled,
}: {
  practice: Practice;
  info: HelpId;
  total: number;
  selection: CaseSelection<Id>;
  selectionMode: boolean;
  onSelectionModeChange: (selecting: boolean) => void;
  /** The ticked cases were put in a set, or taken out of one. */
  onFiled: () => void;
}) {
  const { t } = useT();
  // The header's slots, once it has mounted them.
  const actions = useHeaderSlot(HEADER_ACTIONS_ID);
  const toolbar = useHeaderSlot(HEADER_TOOLBAR_ID);
  const { picker } = useSetsPrototype();
  const selectLabel = t('common.select');
  const strip = useSideStrip();
  const select = (
    <button
      type="button"
      aria-pressed={selectionMode}
      aria-label={selectLabel}
      title={selectLabel}
      onClick={() => { selectionHaptic(); onSelectionModeChange(!selectionMode); }}
      // In the side strip's lower group, as the strip's other buttons.
      className={strip ? groupedIconButtonClass(selectionMode) : iconButtonClass('outline', selectionMode)}
    >
      <SelectIcon />
    </button>
  );

  return (
    <>
      {strip && <StripPortal>{select}</StripPortal>}
      {/* Random, the list's primary button, at the strip's foot. */}
      {strip && (
        <StripPortal primary>
          <Link href={randomPracticePath(practice)} aria-label={t('common.randomPractice')} title={t('common.randomPractice')} className={primaryIconButtonClass()}>
            <ShuffleIcon />
          </Link>
        </StripPortal>
      )}
      {actions && createPortal(
        <>
          <InfoTip help={info} className="shrink-0" />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {!strip && select}
            {picker === 'menu' && !selectionMode && <ShowSetMenu practice={practice} total={total} picked={selection.picked.size} trigger="header" />}
            {!strip && (
              <Link href={randomPracticePath(practice)} title={t('common.randomPractice')} className={buttonClass('primary')}>
                <ShuffleIcon />
                {t('common.randomPractice')}
              </Link>
            )}
          </div>
        </>,
        actions,
      )}
      {toolbar && selectionMode && createPortal(
        // Every control is 32 px (md buttons, the Select, the AUF choice).
        // Three rows on a phone (the selection and Done; the saved sets; the
        // display: the AUF, the cube's colour, F2L's slot colours), two from sm (the display below), one from lg.
        <div data-ui="ListHeaderActions.selection" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-3 pb-3 sm:px-4">
          <div className="order-1 flex items-center gap-2">
            <span className="min-w-[5ch] text-sm tabular-nums text-zinc-500 dark:text-zinc-400" title={t('grid.selectedForRandom', { count: selection.count, total })}>
              {t('grid.shown', { count: selection.count, total })}
            </span>
            <button type="button" onClick={selection.selectAll} className={buttonClass('secondary')}>{t('common.selectAll')}</button>
            <button type="button" onClick={selection.clear} className={buttonClass('secondary')}>{t('common.clear')}</button>
          </div>
          <div className="order-3 w-full sm:order-2 sm:w-auto">
            <PutInSetButton practice={practice} cases={[...selection.selected]} onFiled={onFiled} />
          </div>
          <div className="order-4 flex w-full flex-wrap items-center gap-x-4 gap-y-2 lg:order-3 lg:ml-auto lg:w-auto">
            <AufDisplaySetting practice={practice} />
            <CubeTopSetting practice={practice} />
            {practice === 'f2l' && <F2LSlotSetting />}
          </div>
          <button
            type="button"
            onClick={() => onSelectionModeChange(false)}
            className={`${buttonClass('primary')} order-2 ml-auto sm:order-3 lg:order-4 lg:ml-0`}
          >
            {t('common.done')}
          </button>
        </div>,
        toolbar,
      )}
    </>
  );
}
