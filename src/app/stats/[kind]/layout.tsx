import type { ReactNode } from 'react';
import { CASE_KINDS } from '@/lib/stats-pages';

// Stats' pages for each kind of case, F2L, OLL and PLL, and no other.
export function generateStaticParams() {
  return CASE_KINDS.map((kind) => ({ kind }));
}

export const dynamicParams = false;

export default function StatsKindLayout({ children }: { children: ReactNode }) {
  return children;
}
