import { outputSize, type VideoFrameData } from '@/lib/video-frames/frame-source';
import { CameraError, createFramePicker, type CameraClock, type CameraFacing, type CameraSource } from './camera-source';

// The camera by getUserMedia, each frame drawn from the <video> when the
// browser says it has a new one. That is told once per frame drawn on
// screen, so a busy page misses frames: what the measurements are for.

/** Frames kept for a reader that is behind; about 2 MB each. */
const MOST_WAITING = 30;

export async function openPageCamera(facing: CameraFacing): Promise<CameraSource> {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('none');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      // Without a resize the picture is the camera's own, not cut to a shape.
      video: { facingMode: facing === 'front' ? 'user' : 'environment', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, resizeMode: { ideal: 'none' } } as MediaTrackConstraints,
    });
  } catch (error) {
    const name = (error as DOMException).name;
    throw new CameraError(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'failed', error);
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!;

  const ready: VideoFrameData[] = [];
  let waiting: ((frame: VideoFrameData | null) => void) | null = null;
  let closed = false;
  let clock: CameraClock = 'taken';
  let last = -Infinity;
  let take = createFramePicker(), more = false;

  const timeOf = (now: number, metadata: VideoFrameCallbackMetadata): number => {
    if (clock === 'taken' && metadata.captureTime === undefined) clock = 'stream';
    const time = clock === 'taken' ? metadata.captureTime! / 1000 : clock === 'stream' ? metadata.mediaTime : now / 1000;
    if (time > last || clock === 'arrival') return time;
    // A clock that stands still is none: from here on, when the page got it.
    clock = 'arrival';
    take = createFramePicker();
    return now / 1000;
  };
  const onFrame = (now: number, metadata: VideoFrameCallbackMetadata) => {
    if (closed) return;
    video.requestVideoFrameCallback(onFrame);
    const time = timeOf(now, metadata);
    last = time;
    const picked = take(time);
    if (!picked || (picked === 'between' && !more) || ready.length >= (picked === 'due' ? MOST_WAITING : MOST_WAITING / 2)) return;
    const { width, height } = outputSize(video.videoWidth, video.videoHeight);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.drawImage(video, 0, 0, width, height);
    const frame = { time, width, height, data: context.getImageData(0, 0, width, height).data as Uint8ClampedArray, ...(picked === 'between' && { extra: true as const }) };
    if (waiting) {
      waiting(frame);
      waiting = null;
    } else ready.push(frame);
  };
  video.requestVideoFrameCallback(onFrame);
  video.play().catch(() => {});
  const close = () => {
    if (closed) return;
    closed = true;
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    waiting?.(null);
    waiting = null;
  };
  // A camera taken away ends the frames.
  stream.getVideoTracks()[0].addEventListener('ended', close);

  return {
    way: 'page',
    facing,
    preview: video,
    clock: () => clock,
    more() { more = true; },
    next: () => (closed ? Promise.resolve(null) : ready.length ? Promise.resolve(ready.shift()!) : new Promise((resolve) => { waiting = resolve; })),
    close,
  };
}
