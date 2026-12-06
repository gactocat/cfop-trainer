import type { Metadata } from 'next';
import { RecordsRows } from './RecordsRows';

// Served only by `next dev`: variants of a records row side by side.
export const metadata: Metadata = {
  title: 'Records rows',
  robots: { index: false, follow: false },
};

export default function RecordsRowsPage() {
  return <RecordsRows />;
}
