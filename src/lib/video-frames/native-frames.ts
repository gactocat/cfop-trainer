import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { FRAMES_PER_SECOND, SHORT_SIDE, type FrameSource, type VideoFrameData, type VideoFrameInfo } from './frame-source';

// The iOS app's way (VideoFramesPlugin.swift): the system's picker, frames
// read by AVFoundation, fetched one by one from a scheme of the app's own.

export interface PickedVideo { canceled?: boolean; path: string; bytes: number; loadMs: number; copyMs: number }

interface VideoFramesPlugin {
  pick(options: { compatible?: boolean }): Promise<PickedVideo>;
  open(options: { path: string; fps: number; shortSide: number }): Promise<VideoFrameInfo>;
  next(): Promise<{ end?: boolean; time: number; width: number; height: number; data: string }>;
  close(): Promise<void>;
  discard(): Promise<void>;
  /** `goingOn`: from here on, but against what was free at the last start. */
  startMemory(options?: { goingOn: boolean }): Promise<void>;
  peakMemory(): Promise<{ appBytes: number; deviceDropBytes: number }>;
  /** The simulator's launch arguments; `simulator` false on a device. */
  test(): Promise<{ simulator: boolean; file?: string | null; ways?: string | null; dump?: boolean }>;
  dump(options: { name: string; data: string; first: boolean }): Promise<void>;
  addListener(event: 'progress', listener: (event: { fraction: number }) => void): Promise<PluginListenerHandle>;
}

export const VideoFrames = registerPlugin<VideoFramesPlugin>('VideoFrames');

const FRAME_URL = 'cfop-frames://next';

/** `perSecond` 15 or 30 frames; `shortSide` 0 for the video's own size; `bridge` to get the bytes as base64 over Capacitor's bridge instead. */
export async function openNative(path: string, { perSecond = FRAMES_PER_SECOND, shortSide = SHORT_SIDE, bridge = false } = {}): Promise<FrameSource> {
  const info = await VideoFrames.open({ path, fps: perSecond, shortSide });
  return { info, next: bridge ? nextFromBridge : nextFromScheme, close: () => VideoFrames.close() };
}

async function nextFromScheme(): Promise<VideoFrameData | null> {
  const response = await fetch(FRAME_URL);
  if (response.status === 204) return null;
  if (!response.ok) throw new Error(await response.text());
  const header = (name: string) => Number(response.headers.get(name));
  return { time: header('X-Time'), width: header('X-Width'), height: header('X-Height'), data: new Uint8ClampedArray(await response.arrayBuffer()) };
}

async function nextFromBridge(): Promise<VideoFrameData | null> {
  const frame = await VideoFrames.next();
  if (frame.end) return null;
  const text = atob(frame.data);
  const data = new Uint8ClampedArray(text.length);
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
  return { time: frame.time, width: frame.width, height: frame.height, data };
}
