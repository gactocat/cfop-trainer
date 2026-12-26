'use client';

import { createCaseSelectionHook } from '@/hooks/useCaseSelection';
import * as store from '@/lib/f2l-random-selection-store';
import { F2L_IDS } from '@/types/f2l';

export const useF2LRandomSelection = createCaseSelectionHook('f2l', F2L_IDS, store);
