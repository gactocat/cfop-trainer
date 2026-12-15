import { ColourNeutralDrill } from '@/components/drills/CrossDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Color Neutral', '/drills/color-neutral');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function ColourNeutralPage() { return <ColourNeutralDrill />; }
