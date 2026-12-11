import { CubeMonitor } from '@/components/CubeMonitor';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Cube Monitor', '/cube-monitor');

// Developer mode's smart cube monitor, while the mode is on (others are sent to the top page).
export default function CubeMonitorPage() { return <CubeMonitor />; }
