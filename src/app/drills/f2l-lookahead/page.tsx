import { F2LLookaheadDrill } from '@/components/drills/F2LLookaheadDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('F2L Lookahead', '/drills/f2l-lookahead');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function F2LLookaheadPage() { return <F2LLookaheadDrill />; }
