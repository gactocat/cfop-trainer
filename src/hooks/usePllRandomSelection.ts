'use client';

import { createCaseSelectionHook } from '@/hooks/useCaseSelection';
import * as store from '@/lib/pll-random-selection-store';
import { PLL_IDS } from '@/types/pll';

export const usePllRandomSelection = createCaseSelectionHook('pll', PLL_IDS, store);
