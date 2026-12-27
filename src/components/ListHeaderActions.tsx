'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { labelName } from '@/hooks/useCaseLabels';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import type { LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { HEADER_ACTIONS_ID, HEADER_TOOLBAR_ID } from '@/lib/header-slots';
import { randomPracticePath } from '@/lib/practice-pages';
import type { Practice } from '@/types/practice';
import { AufDisplaySetting } from './AufModeToggle';
import { CubeTopSetting } from './CubeTopSetting';
import { F2LSlotSetting } from './F2LSlotSetting';
import type { HelpId } from '@/i18n/help';
import { CaseLabelDialog } from './CaseLabelDialog';
import { LabelMark, privately } from './CaseLabelMarks';
import { ShowLabelMenu } from './CaseLabelMenus';
import { InfoTip } from './InfoTip';
import { SelectIcon } from './SelectIcon';
import { StripPortal, useSideStrip } from './SideStrip';
import { ShuffleIcon } from './ShuffleIcon';
import { buttonClass, EditIcon, groupedIconButtonClass, Icon, iconButtonClass, primaryIconButtonClass } from './ui';
import { selectionHaptic } from '@/lib/haptics';

const SlidersIcon = () => <Icon><path d="M3 7.5h9M18 7.5h3M3 16.5h3M12 16.5h9" /><circle cx="15" cy="7.5" r="3" /><circle cx="9" cy="16.5" r="3" /></Icon>;
const UndoIcon = () => <Icon className="size-4"><path d="M8.5 4 3.5 9l5 5M3.5 9H15a5.5 5.5 0 0 1 0 11h-4" /></Icon>;

// A list page's controls, in the app header: the page's (i) after its
// title, then the list's display (an icon), what the list shows (every case, a
// label's or those selected; ShowLabelMenu) and Random (those cases at random,
// apart from a case's own practice). Rows under them, in reach down a long
// list: while a label's cases are chosen, whose they are, how many, all, none
// and Done; and with the display open, the AUF, the cube's top or F2L's bottom,
// and F2L's slot. Random is a page of its own. With iPhone Duo's side strip,
// they go in the strip's lower group, Random at its foot.
export function ListHeaderActions({ practice, info, total, picking }: { practice: Practice; info: HelpId; total: number; picking: LabelPicking }) {
  const { t } = useT();
  // The header's slots, once it has mounted them.
  const actions = useHeaderSlot(HEADER_ACTIONS_ID);
  const toolbar = useHeaderSlot(HEADER_TOOLBAR_ID);
  const strip = useSideStrip();
  const [display, setDisplay] = useState(false);
  const displayLabel = t('labels.display');
  const settings = (
    <button
      type="button"
      data-ui="ListHeaderActions.display"
      aria-expanded={display}
      aria-label={displayLabel}
      title={displayLabel}
      onClick={() => { selectionHaptic(); picking.keepPlace(); setDisplay(!display); }}
      // In the side strip's lower group, as the strip's other buttons.
      className={strip ? groupedIconButtonClass(display) : iconButtonClass('outline', display)}
    >
      <SlidersIcon />
    </button>
  );
  const show = <ShowLabelMenu practice={practice} total={total} picking={picking} />;
  // Left with none selected, the list shows what it did before, and Random deals that.
  const random = { href: randomPracticePath(practice), title: t('common.randomPractice'), onClick: () => { if (picking.checked.size === 0) picking.stop(); } };

  return (
    <>
      {strip && <StripPortal>{settings}{show}</StripPortal>}
      {/* Random, the list's primary button, at the strip's foot. */}
      {strip && (
        <StripPortal primary>
          <Link {...random} aria-label={random.title} className={primaryIconButtonClass()}>
            <ShuffleIcon />
          </Link>
        </StripPortal>
      )}
      {actions && createPortal(
        <>
          <InfoTip help={info} className="shrink-0" />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {!strip && settings}
            {!strip && show}
            {!strip && (
              <Link {...random} className={buttonClass('primary')}>
                <ShuffleIcon />
                {t('common.randomPractice')}
              </Link>
            )}
          </div>
        </>,
        actions,
      )}
      {toolbar && (picking.target || display) && createPortal(
        // Every control is 32 px (md buttons, the AUF choice).
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 pb-3 sm:px-4">
          {picking.target && <PickingRows key={picking.target} practice={practice} total={total} picking={picking} />}
          {display && (
            <div data-ui="ListHeaderActions.settings" role="group" aria-label={displayLabel} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <AufDisplaySetting practice={practice} />
              <CubeTopSetting practice={practice} />
              {practice === 'f2l' && <F2LSlotSetting />}
            </div>
          )}
        </div>,
        toolbar,
      )}
    </>
  );
}

/**
 * Over the list while a label's cases are chosen: whose they are (an own
 * label's pencil: its name, look and deletion), how many, all or none (one
 * press takes that back) and Done. Two rows on a phone, one from sm. It takes
 * the focus as it opens, so a screen reader says what the boxes are for, and
 * gives it to the label menu's button at the end.
 */
function PickingRows({ practice, total, picking }: { practice: Practice; total: number; picking: LabelPicking }) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => { rows.current?.focus({ preventScroll: true }); }, []);
  const { chosen } = picking.labels;
  const name = chosen ? labelName(chosen, t) : t('labels.picked');
  const edit = `${t('labels.edit')}: ${name}`;
  const count = picking.checked.size;
  const done = () => {
    picking.stop();
    document.querySelector<HTMLElement>('[data-ui="ShowLabelMenu.button"]')?.focus({ preventScroll: true });
  };
  return (
    <div ref={rows} tabIndex={-1} role="group" aria-label={t('labels.chooseFor', { name })} data-ui="ListHeaderActions.picking"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 outline-none">
      <div className="order-1 flex min-h-8 min-w-0 flex-1 items-center gap-2 sm:flex-none">
        {chosen ? <LabelMark look={chosen} /> : <SelectIcon className="size-4 shrink-0 text-zinc-500 dark:text-zinc-400" />}
        <span {...privately(chosen)} title={name} className="min-w-0 truncate text-sm font-semibold sm:max-w-56">{name}</span>
        <span className="shrink-0 text-sm tabular-nums text-zinc-500 dark:text-zinc-400">
          <span aria-hidden title={t('labels.count', { count, total })}>{count}/{total}</span>
          <span role="status" className="sr-only">{t('labels.count', { count, total })}</span>
        </span>
        {chosen?.kind === 'own' && (
          <button type="button" data-ui="ListHeaderActions.edit" aria-label={edit} title={edit} onClick={() => setEditing(true)} className={iconButtonClass()}><EditIcon /></button>
        )}
      </div>
      <button type="button" data-ui="ListHeaderActions.done" onClick={done} className={`${buttonClass('primary')} order-2 sm:order-3 sm:ml-auto`}>{t('common.done')}</button>
      <div className="order-3 flex w-full items-center gap-2 sm:order-2 sm:w-auto">
        <button type="button" data-ui="ListHeaderActions.all" onClick={() => { selectionHaptic(); picking.all(); }} className={buttonClass('secondary')}>{t('labels.selectAll')}</button>
        <button type="button" data-ui="ListHeaderActions.none" onClick={() => { selectionHaptic(); picking.none(); }} className={buttonClass('secondary')}>{t('labels.deselectAll')}</button>
        {/* Its place is kept, so nothing moves as it comes. */}
        <button type="button" data-ui="ListHeaderActions.undo" onClick={() => { selectionHaptic(); rows.current?.focus({ preventScroll: true }); picking.undo?.(); }} className={`${buttonClass('secondary')} ${picking.undo ? '' : 'invisible'}`}>
          <UndoIcon />
          {t('labels.undo')}
        </button>
      </div>
      {editing && chosen && <CaseLabelDialog labels={picking.labels} label={chosen} cases={[]} practice={practice} onDeleted={picking.removed} onClose={() => setEditing(false)} />}
    </div>
  );
}
