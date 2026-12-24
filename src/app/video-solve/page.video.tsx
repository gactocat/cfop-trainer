import { VideoSolve } from '@/components/VideoSolve';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Solve from a video', '/video-solve');

// Developer mode in the iOS app only, and only in a build made with the
// reader's networks (docs/video-solve.md): `.video.tsx` is no page elsewhere.
export default function VideoSolvePage() { return <VideoSolve />; }
