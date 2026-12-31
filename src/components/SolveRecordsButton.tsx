'use client';

import type { ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { SOLVE_STATS_PATH, solveRecordsPath } from '@/lib/solve/solve-pages';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { HeaderPageLink } from './HeaderPageLink';
import { InfoTip } from './InfoTip';
import { StatsIcon } from './StatsIcon';
import { Icon } from './ui';

export function RecordsIcon() {
  return <Icon><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></Icon>;
}

// A solve page's records (its kind's), behind a link in the app header:
// a page of their own (SolveRecordsPage), the solve kept as it was behind it.
// No link until there is a solve to list; its place kept while that is not
// known (hasSolves). The page's (i) goes after its title. Full Solve's opens
// Stats, which shows its solves and leads to all of them, under the solve too.
export function SolveRecordsButton({ mode, show, action }: { mode: SolveMode; show: boolean | null; action?: ReactNode }) {
  const { t } = useT();
  const stats = mode === 'cfop';
  return <HeaderPageLink label={t(stats ? 'stats.title' : 'solve.records.title')} icon={stats ? <StatsIcon /> : <RecordsIcon />}
    href={stats ? SOLVE_STATS_PATH : solveRecordsPath(mode)} show={show} action={action}
    lead={<InfoTip help={`solve.screen.${mode}`} className="shrink-0" />} />;
}
