// How a solve in front of the camera is taken, a choice of this device:
// localStorage directly, never the account (as replay-speed-store.ts).

import type { CameraFacing, CameraWay } from './camera-source';
import type { CameraWidth } from './camera-view';

const STORAGE_KEY = 'cfop:camera-solve:v1';

export interface CameraSettings {
  facing: CameraFacing;
  way: CameraWay;
  /** How much the app's own camera sees. */
  view: CameraWidth;
  /** Keep the frames of a solve that could not be read on the device. Off until its owner turns it on. */
  keepFrames: boolean;
}

const DEFAULT: CameraSettings = { facing: 'front', way: 'native', view: 'wide', keepFrames: false };

let cached: CameraSettings | null = null;
const listeners = new Set<() => void>();

function decode(raw: string | null): CameraSettings {
  const saved = raw === null ? null : JSON.parse(raw) as Partial<CameraSettings> | null;
  const view = saved?.view === 'standard' || /^[\d.]+:[\d.]+$/.test(saved?.view ?? '') ? saved!.view! : 'wide';
  return { facing: saved?.facing === 'back' ? 'back' : 'front', way: saved?.way === 'page' ? 'page' : 'native', view, keepFrames: saved?.keepFrames === true };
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
