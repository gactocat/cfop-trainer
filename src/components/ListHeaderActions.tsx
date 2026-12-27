'use client';

import Link from '@/components/LocaleLink';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import type { LabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { HEADER_ACTIONS_ID } from '@/lib/header-slots';
import { randomPracticePath } from '@/lib/practice-pages';
import type { Practice } from '@/types/practice';
import type { HelpId } from '@/i18n/help';
import { InfoTip } from './InfoTip';
import { StripPortal, useSideStrip } from './SideStrip';
import { ShuffleIcon } from './ShuffleIcon';
import { buttonClass, primaryIconButtonClass } from './ui';

// A list page's part of the app header: the page's (i) after its title, and
// Random (the cases the list shows, at random, apart from a case's own
// practice), a page of its own. What changes the list is above it (ListTools),
// also while a label's cases are chosen. With iPhone Duo's side strip Random is
// at the strip's foot.
export function ListHeaderActions({ practice, info, picking }: { practice: Practice; info: HelpId; picking: LabelPicking }) {
  const { t } = useT();
  // The header's slot, once it has mounted it.
  const actions = useHeaderSlot(HEADER_ACTIONS_ID);
  const strip = useSideStrip();
  // Left with none selected, the list shows what it did before, and Random deals that.
  const random = { href: randomPracticePath(practice), title: t('common.randomPractice'), onClick: () => { if (picking.checked.size === 0) picking.stop(); } };

  return (
    <>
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
          {!strip && (
            <Link {...random} className={`${buttonClass('primary')} ml-auto`}>
              <ShuffleIcon />
              {t('common.randomPractice')}
            </Link>
          )}
        </>,
        actions,
      )}
    </>
  );
}
