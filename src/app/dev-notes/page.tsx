import { DevNotes } from '@/components/DevNotes';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Developer Notes', '/dev-notes');

// Developer mode's notes, for developers only (others are sent to the top page).
export default function DevNotesPage() { return <DevNotes />; }
