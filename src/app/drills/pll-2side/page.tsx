import { PllTwoSideDrill } from '@/components/drills/PllTwoSideDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('PLL 2-Side', '/drills/pll-2side');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function PllTwoSidePage() { return <PllTwoSideDrill />; }
