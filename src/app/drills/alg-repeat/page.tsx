import { AlgRepeatDrill } from '@/components/drills/AlgRepeatDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Algorithm Repeat', '/drills/alg-repeat');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function AlgRepeatPage() { return <AlgRepeatDrill />; }
