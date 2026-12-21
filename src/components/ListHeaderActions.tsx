'use client';

import Link from '@/components/LocaleLink';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { HEADER_ACTIONS_ID, HEADER_TOOLBAR_ID } from '@/lib/header-slots';
import { randomPracticePath } from '@/lib/practice-pages';
import type { SelectionPreset } from '@/lib/selection-presets-store';
import type { Practice } from '@/types/practice';
import { AufDisplaySetting } from './AufModeToggle';
import { CubeTopSetting } from './CubeTopSetting';
import { F2LSlotSetting } from './F2LSlotSetting';
import type { HelpId } from '@/i18n/help';
import { InfoTip } from './InfoTip';
import { SelectIcon } from './SelectIcon';
import { SelectionPresetsBar } from './SelectionPresetsBar';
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
  practice, info, total, selection, presets, selectionMode, onSelectionModeChange,
}: {
  practice: Practice;
  info: HelpId;
  total: number;
  selection: {
    selected: Set<Id>;
    count: number;
    selectAll: () => void;
    clear: () => void;
    replace: (ids: Iterable<Id>) => void;
  };
  presets: {
    presets: SelectionPreset<Id>[];
    save: (name: string, ids: Iterable<Id>) => unknown;
    update: (presetId: string, name: string, ids: Iterable<Id>) => void;
    remove: (presetId: string) => void;
    current: string | null;
    setCurrent: (presetId: string | null) => void;
  };
  selectionMode: boolean;
  onSelectionModeChange: (selecting: boolean) => void;
}) {
  const { t } = useT();
  // The header's slots, once it has mounted them.
  const actions = useHeaderSlot(HEADER_ACTIONS_ID);
  const toolbar = useHeaderSlot(HEADER_TOOLBAR_ID);
  const leftOut = selection.count < total;
  const selectLabel = leftOut
    ? t('grid.selectShown', { count: selection.count, total })
    : t('common.select');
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
      {leftOut && !selectionMode && (
        <span aria-hidden className={`absolute ${strip ? '-right-1 -top-1 min-w-[1.3rem] px-[5px] text-[11.5px] leading-[1.3rem]' : '-right-1.5 -top-1.5 min-w-[1.125rem] px-1 text-[10px] leading-[1.125rem]'} rounded-full bg-emerald-600 text-center font-semibold text-white tabular-nums`}>
          {selection.count}
        </span>
      )}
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
            <button type="button" onClick={() => { selection.clear(); presets.setCurrent(null); }} className={buttonClass('secondary')}>{t('common.clear')}</button>
          </div>
          <SelectionPresetsBar
            presets={presets.presets}
            current={presets.current}
            selected={selection.selected}
            onLoad={(preset) => {
              selection.replace(preset.ids);
              presets.setCurrent(preset.id);
            }}
            onSave={(name, ids) => {
              track('case_set_saved', { practice, cases: ids.length, updated: false });
              presets.save(name, ids);
            }}
            onUpdate={(presetId, name, ids) => {
              track('case_set_saved', { practice, cases: ids.length, updated: true });
              presets.update(presetId, name, ids);
            }}
            onDelete={presets.remove}
            className="order-3 w-full sm:order-2 sm:w-auto"
          />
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
