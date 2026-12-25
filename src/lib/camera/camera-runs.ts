// What reading each solve in front of the camera cost, since the app was
// opened: the measurements' lines (CameraMeasures.tsx). In memory only.

import type { LiveMeasures } from '@/lib/video-reader/live-client';
import type { SearchMeasure } from '@/lib/video-reader/live-reader';
import type { ThermalState } from './native-camera';

export interface CameraRun {
  /** The hand's time, and whether the turns were read. */
  ms: number;
  read: boolean;
  /** The solve began from the scramble shown. */
  asShown: boolean | null;
  fit: number | null;
  mirrored: boolean | null;
  battery: number | null;
  thermal: ThermalState | null;
  /** ms of the search alone. */
  search: number | null;
  /** How often it was done. */
  searches: number;
  measures: LiveMeasures;
  /** Its search once more with fewer and with many more states, where that is asked for; the last one is being done while there is one fewer than asked. */
  wide?: { asked: number; done: WideSearch[] };
}
/** What one search took: null bytes where the phone does not tell, null altogether where it could not be done. */
export interface WideSearch { states: number; measure: (SearchMeasure & { memory: number | null }) | null }
export interface CameraRunRow extends CameraRun { number: number }

const NONE: readonly CameraRunRow[] = [];
let runs = NONE;
const listeners = new Set<() => void>();
export const getCameraRuns = () => runs;
export const getServerCameraRuns = () => NONE;
export function subscribeCameraRuns(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function noteRun(run: CameraRun): CameraRunRow {
  const row = { ...run, number: runs.length + 1 };
  runs = [...runs, row];
  listeners.forEach((listener) => listener());
  return row;
}

export function noteWide(number: number, wide: NonNullable<CameraRun['wide']>): void {
  runs = runs.map((run) => (run.number === number ? { ...run, wide } : run));
  listeners.forEach((listener) => listener());
}
