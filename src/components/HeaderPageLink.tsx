'use client';

import Link from '@/components/LocaleLink';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import { HEADER_ACTIONS_ID } from '@/lib/header-slots';
import { StripPortal, useSideStrip } from './SideStrip';
import { groupedIconButtonClass, iconButtonClass } from './ui';

// A page under this one (a solve's records, a practice's session), kept out
// of the way of what the page is for: an icon at the right of the app
// header, as the list pages keep their controls there, that opens it as a
// page of its own (back in the header returns here, as it was left; see
// KeptScreen). `lead` goes after the page's title (its (i), for example).
// The icon shows only once there is something to see there (`show`); it is
// the last thing on the row, so coming nothing else moves. While that is not
// known yet (`show` null: the solves still loading) its place is kept
// empty, so it never shows late or comes and goes. `action` is the
// page's own button, last on the row (a case's Practice): the icon comes
// before it, which then stays where it is. With iPhone Duo's side strip the
// icon goes in the strip's lower group, the rest stays in the header.
export function HeaderPageLink({ label, icon, href, lead, action, show = true }: {
  label: string;
  icon: ReactNode;
  href: string;
  lead?: ReactNode;
  action?: ReactNode;
  show?: boolean | null;
}) {
  const actions = useHeaderSlot(HEADER_ACTIONS_ID);
  const strip = useSideStrip();
  const link = show ? (
    <Link href={href} aria-label={label} title={label} className={iconButtonClass('secondary')}>
      {icon}
    </Link>
  ) : show === null && (
    <span aria-hidden className={`${iconButtonClass('secondary')} invisible`}>{icon}</span>
  );
  return (
    <>
      {actions && createPortal(
        <>
          {lead}
          {strip ? action && <div className="ml-auto flex shrink-0 items-center gap-item">{action}</div>
            : (show !== false || action) && (
              <div className="ml-auto flex shrink-0 items-center gap-item">
                {link}
                {action}
              </div>
            )}
        </>,
        actions,
      )}
      {/* In the strip's lower group: only once it is known to be there, so the group never holds an empty place. */}
      {strip && show && (
        <StripPortal>
          <Link href={href} aria-label={label} title={label} className={groupedIconButtonClass()}>{icon}</Link>
        </StripPortal>
      )}
    </>
  );
}
