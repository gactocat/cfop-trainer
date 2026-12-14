import { AdminConsole } from '@/components/AdminConsole';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Admin console', '/console');

// The admin console, for developers only (others are sent to the top page).
export default function ConsolePage() { return <AdminConsole />; }
