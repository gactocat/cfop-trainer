'use client';

import { useEffect } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { carryOutEarlyInput } from '@/lib/early-input';

/** Carries out what was chosen or typed before React had the page (lib/early-input.ts), once what is stored is shown. */
export function EarlyInput(): null {
  const mounted = useMounted();
  useEffect(() => { if (mounted) carryOutEarlyInput(); }, [mounted]);
  return null;
}
