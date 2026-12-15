import { CrossPlanDrill } from '@/components/drills/CrossDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Cross Planning', '/drills/cross-plan');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function CrossPlanPage() { return <CrossPlanDrill />; }
