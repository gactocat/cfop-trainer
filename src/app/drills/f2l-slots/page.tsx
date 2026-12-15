import { F2LSlotsDrill } from '@/components/drills/F2LSlotsDrill';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('F2L 4 Slots', '/drills/f2l-slots');

// A drill being tried out: developer mode only (others are sent to the top page).
export default function F2LSlotsPage() { return <F2LSlotsDrill />; }
