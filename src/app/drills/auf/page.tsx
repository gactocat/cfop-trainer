import { AufDrill } from '@/components/drills/AufDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('AUF Prediction', '/drills/auf');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function AufPage() { return <AufDrill />; }
