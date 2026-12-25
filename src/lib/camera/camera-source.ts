// Frames from a camera for the reader (docs/camera-solve.md): 15 a second,
// upright, never mirrored, each with its own time: the short side 540 px, or
// from the app's camera a small copy of a larger picture and the part of it
// where the cube is.
// Two ways give the same thing, so that one build can compare them: the web
// view's own camera (page-camera.ts, which a website could use too) and
// AVFoundation (native-camera.ts).

import { FRAMES_PER_SECOND, type VideoFrameData } from '@/lib/video-frames/frame-source';
import type { CameraLens, PhoneCamera, SensorShape } from './camera-view';

export type CameraWay = 'page' | 'native';
export type CameraFacing = 'front' | 'back';

/** Where a frame's time comes from: when it was taken, the stream's own clock, or (the others missing) when the page got it. */
export type CameraClock = 'taken' | 'stream' | 'arrival';

/** The camera as it was opened, and the phone's others. */
export interface OpenedCamera {
  name: string;
  lens: CameraLens;
  /** The sensor's picture before it is made upright and smaller. */
  format: { width: number; height: number };
  shape: SensorShape | null;
  /** Degrees seen across and down the upright picture; null when not told. */
  seen: { across: number; down: number } | null;
  /** Straight lines are kept straight: `none` for a camera that cannot. */
  straightened: 'yes' | 'no' | 'none';
  cameras: PhoneCamera[];
  /** Its id, among them. */
  id: string | null;
  /** The upright picture, all of its pixels. */
  frame: { width: number; height: number };
}

export interface CameraSource {
  way: CameraWay;
  facing: CameraFacing;
  /** What the picture is shown in; stays in the page while the camera is on. */
  preview: HTMLVideoElement | HTMLCanvasElement;
  clock: () => CameraClock;
  /** Only the app's own camera says. */
  opened?: () => OpenedCamera | null;
  /** Where the cube is looked for next, in the whole picture's pixels: frames come with more of them there (the app's camera only). */
  follow?: (box: { x: number; y: number; side: number } | null) => void;
  /** Something for the phone's own report of this opening, by its name; the last of a name counts. */
  note?: (name: string, value: object) => void;
  /** From now on the frames between the 15 a second too, marked `extra`: of a large picture the part round the cube, or all of it. They are the first to be left out where the phone does not keep up. */
  more?: (which: MoreFrames) => void;
  /** The next frame, waiting for it; null once closed. */
  next(): Promise<VideoFrameData | null>;
  close(): void;
}

export type MoreFrames = 'part' | 'whole';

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
/** A frame between two is this far from the last (s): a camera of 60 a second gives one of its three. */
const BETWEEN = 1 / 45;

/** Which of a camera's frames to keep, asked in time order: one `due` for each 1/15 s, whatever its own rate, and one `between` two of those. As CameraFeed.swift does. */
export function createFramePicker() {
  let due = -Infinity, last = -Infinity;
  return (time: number): 'due' | 'between' | null => {
    if (time < due - EARLY) {
      if (time - last < BETWEEN) return null;
      last = time;
      return 'between';
    }
    due = Math.max(due + STEP, time + STEP / 2);
    last = time;
    return 'due';
  };
}
