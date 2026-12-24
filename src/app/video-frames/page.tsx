import { VideoFramesTest } from '@/components/VideoFramesTest';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Video frames', '/video-frames');

// A spike (docs/video-frames.md), developer mode in the iOS app only.
export default function VideoFramesPage() { return <VideoFramesTest />; }
