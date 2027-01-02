'use client';

import type { ComponentProps, ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { buttonClass, ChevronIcon } from './ui';

/**
 * The way to all of a list that shows only its first few, with how many there
 * are: at the right of the list's own name, so it says what it opens, its
 * chevron over the rows' (their words end where its do). A finger has 44 px,
 * no more, as a switch or the first row may be close under it.
 */
export function ShowAll({ children, ...link }: { children: ReactNode; 'data-ui': string } & Pick<ComponentProps<typeof Link>, 'href' | 'onClick'>) {
  return (
    <Link {...link} className={`${buttonClass('plain')} -mr-item pr-item! pointer-coarse:after:-inset-y-1.5!`}>
      {children}
      <ChevronIcon className="size-4 text-faint" />
    </Link>
  );
}
