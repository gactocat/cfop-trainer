'use client';

import { createCaseSelectionHook } from '@/hooks/useCaseSelection';
import * as store from '@/lib/oll-random-selection-store';
import { OLL_IDS } from '@/types/oll';

export const useOLLRandomSelection = createCaseSelectionHook('oll', OLL_IDS, store);
