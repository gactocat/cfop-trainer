// Frames of a video for the reader: 15 a second, upright, the short side 540
// px, 8-bit SDR. A spike (docs/video-frames.md): the native way and the web
// ways give the same thing, so they can be compared.

export const FRAMES_PER_SECOND = 15;
export const SHORT_SIDE = 540;
/** For a fast solve: turns closer than two frames of 15 apart are told by these. */
export const MANY_A_SECOND = 30;
/** How many a second frames came, by their times: the frames counted in the reader are a part of a second. */
export function framesASecond(times: readonly number[]): number {
  const steps = times.slice(1).map((time, i) => time - times[i]).sort((a, b) => a - b);
  return steps[steps.length >> 1] < 1.5 / MANY_A_SECOND ? MANY_A_SECOND : FRAMES_PER_SECOND;
}

export interface VideoFrameData {
  /** The frame's own time in the video, seconds. */
  time: number;
  width: number;
  height: number;
  /** RGBA, no padding. */
  data: Uint8ClampedArray;
  /** The whole picture's size, where `data` is a smaller copy of it (lib/camera/native-camera.ts). */
  whole?: { width: number; height: number };
  /** Then also the part of it where the cube is looked for, with more of its pixels. */
  part?: FrameCut;
  /** Between two of the 15 a second (MANY_A_SECOND): for after the solve. Only `part` may be there, `data` empty. */
  extra?: true;
  /** The camera's focal length in the picture's pixels (the whole one's), where it is known. */
  focal?: number;
}

/** A part of a picture: where its corner is there, and how many of the picture's pixels one of its own is wide. */
export interface FrameCut {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
  /** RGBA, no padding. */
  data: Uint8ClampedArray;
}

export interface VideoFrameInfo {
  codec: string;
  hdr: boolean | null;
  duration: number;
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
  expected: number;
  /** When it was filmed (ms since 1970), as the file says; absent when it does not or was not asked. */
  filmed?: number | null;
}

export interface FrameSource {
  info: VideoFrameInfo;
  /** The next frame in time order, null after the last. */
  next(): Promise<VideoFrameData | null>;
  close(): Promise<void>;
}

/** The size frames come out at: the short side 540, never larger than the video. */
export function outputSize(width: number, height: number, shortSide = SHORT_SIDE): { width: number; height: number } {
  const scale = Math.min(1, shortSide / Math.min(width, height));
  return { width: Math.round((width * scale) / 2) * 2, height: Math.round((height * scale) / 2) * 2 };
}

/** How many frames a video of this length has at 15 a second: every k / 15 before its end. */
export const expectedFrames = (duration: number) => Math.ceil(duration * FRAMES_PER_SECOND - 1e-6);

/**
 * The frames to keep of a video's own, as indices into its sorted times: the
 * nearest to each 1/15 s, leaning to an even step after the last one, never
 * one twice. As VideoFrameReader.swift picks them.
 */
export function pickFrames(times: number[], duration: number, fps = FRAMES_PER_SECOND): number[] {
  const picked: number[] = [];
  let at = 0;
  for (let k = 0; k / fps < duration; k++) {
    const wanted = k / fps;
    while (at < times.length - 1 && times[at] < wanted) at++;
    const last = picked.length ? times[picked[picked.length - 1]] : null;
    const distance = (time: number) => Math.abs(time - wanted) + (last === null ? 0 : 0.5 * Math.abs(time - last - 1 / fps));
    const pick = at > 0 && distance(times[at - 1]) <= distance(times[at]) ? at - 1 : at;
    if (last === null || times[pick] > last) picked.push(pick);
  }
  return picked;
}
