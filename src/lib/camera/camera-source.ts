// Frames from a camera for the reader (docs/camera-solve.md): 15 a second,
// upright, the short side 540 px, never mirrored, each with its own time.
// Two ways give the same thing, so that one build can compare them: the web
// view's own camera (page-camera.ts, which a website could use too) and
// AVFoundation (native-camera.ts).

import { FRAMES_PER_SECOND, type VideoFrameData } from '@/lib/video-frames/frame-source';

export type CameraWay = 'page' | 'native';
export type CameraFacing = 'front' | 'back';

/** Where a frame's time comes from: when it was taken, the stream's own clock, or (the others missing) when the page got it. */
export type CameraClock = 'taken' | 'stream' | 'arrival';

export interface CameraSource {
  way: CameraWay;
  facing: CameraFacing;
  /** What the picture is shown in; stays in the page while the camera is on. */
  preview: HTMLVideoElement | HTMLCanvasElement;
  clock: () => CameraClock;
  /** The next frame, waiting for it; null once closed. */
  next(): Promise<VideoFrameData | null>;
  close(): void;
}

export type CameraProblem = 'denied' | 'none' | 'failed';

export class CameraError extends Error {
  problem: CameraProblem;
  constructor(problem: CameraProblem, cause?: unknown) {
    super(problem, { cause });
    this.name = 'CameraError';
    this.problem = problem;
  }
}

const STEP = 1 / FRAMES_PER_SECOND;
/** Half of a 30 fps camera's step: the frame nearest each 1/15 s is taken. */
const EARLY = 1 / 60;

/** Which of a camera's frames to keep, asked in time order: one for each 1/15 s, whatever its own rate. As CameraFeed.swift does. */
export function createFramePicker() {
  let due = -Infinity;
  return (time: number): boolean => {
    if (time < due - EARLY) return false;
    due = Math.max(due + STEP, time + STEP / 2);
    return true;
  };
}
