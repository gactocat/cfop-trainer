'use client';

import type { ComponentProps, ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { oldButtonClass, useTrial } from './Trial';
import { buttonClass, ChevronIcon } from './ui';

/**
 * The way to all of a list that shows only its first few, with how many there
 * are: at the right of the list's own name, so it says what it opens, its
 * chevron over the rows' (their words end where its do). A finger has 44 px,
 * no more, as a switch or the first row may be close under it.
 *
 * The trial also draws it at the list's end (`at`), where it was: each place asks, and one is given.
 */
export function ShowAll({ at = 'head', children, ...link }: { at?: 'head' | 'foot'; children: ReactNode; 'data-ui': string } & Pick<ComponentProps<typeof Link>, 'href' | 'onClick'>) {
  const { all } = useTrial();
  if ((all === 'a') !== (at === 'head')) return null;
  if (all === 'old') return <Link {...link} className={`${oldButtonClass('secondary')} mt-item`}>{children}</Link>;
  const quiet = (
    <Link {...link} className={`${buttonClass('plain')} -mr-item pr-item! pointer-coarse:after:-inset-y-1.5!`}>
      {children}
      <ChevronIcon className="size-4 text-faint" />
    </Link>
  );
  if (all === 'a') return quiet;
  return all === 'c' ? <div className="mt-item flex justify-end">{quiet}</div>
    : <div className="mt-item flex justify-center"><Link {...link} className={buttonClass('secondary')}>{children}</Link></div>;
}
