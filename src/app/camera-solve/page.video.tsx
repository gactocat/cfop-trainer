import { CameraSolve } from '@/components/CameraSolve';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Solve in front of the camera', '/camera-solve');

// Developer mode in the iOS app only, and only in a build made with the
// reader's networks (docs/camera-solve.md): `.video.tsx` is no page elsewhere.
export default function CameraSolvePage() { return <CameraSolve />; }
