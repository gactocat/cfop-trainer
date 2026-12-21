'use client';

import { usePathname } from '@/hooks/useAppNavigation';
import { useEffect } from 'react';
import { notePage, startSupportTrail } from '@/lib/inquiry/support-trail';

/** Keeps, in memory, the pages and errors the contact form offers to send (lib/inquiry/support-trail.ts). */
export function SupportTrail(): null {
  const pathname = usePathname();
  useEffect(() => { startSupportTrail(); }, []);
  useEffect(() => { if (pathname) notePage(pathname); }, [pathname]);
  return null;
}
