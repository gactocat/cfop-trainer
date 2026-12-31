'use client';

import { useSyncExternalStore } from 'react';
import { getServerStatsSample, getStatsSample, subscribeStatsSample } from '@/lib/stats-sample';

/** SAMPLE, this branch only: whether Stats and Full Solve's records are shown as one (stats-sample.ts). */
export const useStatsMerged = () => useSyncExternalStore(subscribeStatsSample, getStatsSample, getServerStatsSample) === 'merged';
