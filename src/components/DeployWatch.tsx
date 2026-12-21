'use client';

import { usePathname } from '@/hooks/useAppNavigation';
import { useEffect } from 'react';
import { noteShownPage, startDeployWatch } from '@/lib/deploy-watch';

/** Moves to a page whole once a newer deploy is out (lib/deploy-watch.ts). */
export function DeployWatch(): null {
  const pathname = usePathname();
  useEffect(() => { startDeployWatch(); }, []);
  useEffect(() => { noteShownPage(); }, [pathname]);
  return null;
}
