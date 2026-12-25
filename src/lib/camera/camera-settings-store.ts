// How a solve in front of the camera is taken, a choice of this device:
// localStorage directly, never the account (as replay-speed-store.ts).

import type { CameraFacing, CameraWay } from './camera-source';
import { CAMERA_KINDS, type CameraKind, type OldView } from './camera-view';

const STORAGE_KEY = 'cfop:camera-solve:v1';

export interface CameraSettings extends OldView {
  /** The camera chosen; null: none yet, `facing` and `view` say which was used before there was a choice. */
  camera: CameraKind | null;
  /** The side the web view's camera is on. */
  facing: CameraFacing;
  way: CameraWay;
  /** Keep the frames of a solve that could not be read on the device. Off until its owner turns it on. */
  keepFrames: boolean;
  /** Frames a second while the clock runs: 30 for fast solves, those between read after the stop. */
  perSecond: 15 | 30;
  /** Search each solve again with many more states, for what that takes on this phone. */
  measureWide: boolean;
}

const DEFAULT: CameraSettings = { camera: null, facing: 'front', way: 'native', view: 'wide', keepFrames: false, perSecond: 15, measureWide: false };

let cached: CameraSettings | null = null;
const listeners = new Set<() => void>();

function decode(raw: string | null): CameraSettings {
  const saved = raw === null ? null : JSON.parse(raw) as Partial<CameraSettings> | null;
  const camera = CAMERA_KINDS.find((kind) => kind === saved?.camera) ?? null, view = typeof saved?.view === 'string' ? saved.view : DEFAULT.view;
  return { camera, view, facing: saved?.facing === 'back' ? 'back' : 'front', way: saved?.way === 'page' ? 'page' : 'native', keepFrames: saved?.keepFrames === true, perSecond: saved?.perSecond === 30 ? 30 : 15, measureWide: saved?.measureWide === true };
}

export function getCameraSettings(): CameraSettings {
  if (typeof window === 'undefined') return DEFAULT;
  if (cached === null) {
    try {
      cached = decode(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      cached = DEFAULT;
    }
  }
  return cached;
}

export const getServerCameraSettings = (): CameraSettings => DEFAULT;

export function subscribeCameraSettings(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setCameraSettings(patch: Partial<CameraSettings>) {
  cached = { ...getCameraSettings(), ...patch };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  } catch {
    // Private mode or full storage: kept for this page only.
  }
  listeners.forEach((listener) => listener());
}
