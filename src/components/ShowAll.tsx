'use client';

import type { ComponentProps, ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { buttonClass } from './ui';

/**
 * The way to all of a list that shows only its first few, with how many there
 * are: under its last row, in the middle. Drawn only where there are more, so
 * nothing of its place is left.
 */
export function ShowAll({ children, ...link }: { children: ReactNode; 'data-ui': string } & Pick<ComponentProps<typeof Link>, 'href' | 'onClick'>) {
  return (
    <div className="mt-item flex justify-center">
      <Link {...link} className={buttonClass('secondary')}>{children}</Link>
    </div>
  );
}
