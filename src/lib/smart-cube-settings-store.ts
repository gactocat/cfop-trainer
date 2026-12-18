import type { SmartCubeBrand } from '@/lib/smart-cube/cube-protocol';
import { DEFAULT_HOLDING, isCubeHolding, type CubeHolding } from '@/lib/smart-cube/holding';

// Smart cube preferences belong to this device (which cube is near, how it is
// held), so they live in localStorage directly instead of going through the
// persistence layer: guests and accounts alike keep them on the device, and
// they never enter the account document.
const STORAGE_KEY = 'cfop:smart-cube:v1';

export interface SmartCubeSettings {
  holding: CubeHolding;
  /** MAC address per advertised device name, remembered after a successful connection. */
  macs: Readonly<Record<string, string>>;
  /**
   * No-scramble chosen as a third random-training mode (versions before the
   * two modes). It now reads as no setup (`practiceModeFrom`) and is cleared
   * when a mode is chosen; with no setup, a connected cube gives no-scramble.
   */
  noScramble: boolean;
  /**
   * The cube last connected in the iOS app, so it can connect again without a
   * scan. `id` is CoreBluetooth's identifier, which only this installation knows.
   */
  lastCube: Readonly<{ id: string; name: string }> | null;
  /**
   * The brand of the cube last connected in the browser: with it (or a MAC
   * saved) the browser's chooser opens at once, without asking which cube.
   */
  webBrand: SmartCubeBrand | null;
  /** A turn on a cube has been seen coming in once: the check after connecting is not shown again. */
  verified: boolean;
}

// Versions before kept `autoAdvance` here too (the next case by itself once
// the cube rested); it is no longer read, and dropped when the settings are saved.
const DEFAULTS: SmartCubeSettings = { holding: DEFAULT_HOLDING, macs: {}, noScramble: false, lastCube: null, webBrand: null, verified: false };

const BRANDS: readonly SmartCubeBrand[] = ['gan', 'moyu', 'qiyi', 'giiker', 'gocube'];
const isBrand = (value: unknown): value is SmartCubeBrand => (BRANDS as readonly unknown[]).includes(value);

function decode(raw: unknown): SmartCubeSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULTS;
  const value = raw as Partial<SmartCubeSettings>;
  const macs: Record<string, string> = {};
  if (typeof value.macs === 'object' && value.macs !== null) {
    for (const [name, mac] of Object.entries(value.macs)) if (typeof mac === 'string') macs[name] = mac;
  }
  const last = value.lastCube as { id?: unknown; name?: unknown } | null | undefined;
  return {
    holding: isCubeHolding(value.holding) ? value.holding : DEFAULT_HOLDING,
    macs,
    noScramble: value.noScramble === true,
    lastCube: typeof last?.id === 'string' && typeof last.name === 'string' ? { id: last.id, name: last.name } : null,
    // Both absent before 2026-12-19.
    webBrand: isBrand(value.webBrand) ? value.webBrand : null,
    verified: value.verified === true,
  };
}

let cached: SmartCubeSettings | null = null;
const listeners = new Set<() => void>();

export function getSnapshot(): SmartCubeSettings {
  if (typeof window === 'undefined') return DEFAULTS;
  if (cached === null) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      cached = raw === null ? DEFAULTS : decode(JSON.parse(raw));
    } catch {
      cached = DEFAULTS;
    }
  }
  return cached;
}

export const getServerSnapshot = () => DEFAULTS;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function write(next: SmartCubeSettings) {
  cached = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: keep the value for this page only.
  }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    cached = null;
    listeners.forEach((l) => l());
  });
}

export function setHolding(holding: CubeHolding) {
  if (getSnapshot().holding === holding) return;
  write({ ...getSnapshot(), holding });
}

export function setNoScramble(noScramble: boolean) {
  if (getSnapshot().noScramble === noScramble) return;
  write({ ...getSnapshot(), noScramble });
}

export function rememberMac(deviceName: string, mac: string) {
  const current = getSnapshot();
  if (current.macs[deviceName] === mac) return;
  write({ ...current, macs: { ...current.macs, [deviceName]: mac } });
}

export function rememberLastCube(id: string, name: string) {
  const current = getSnapshot();
  if (current.lastCube?.id === id && current.lastCube.name === name) return;
  write({ ...current, lastCube: { id, name } });
}

export function rememberWebBrand(brand: SmartCubeBrand) {
  if (getSnapshot().webBrand === brand) return;
  write({ ...getSnapshot(), webBrand: brand });
}

export function markVerified() {
  if (getSnapshot().verified) return;
  write({ ...getSnapshot(), verified: true });
}

/** Whether a cube has been connected on this device before (a brand or a MAC kept, or the app's last cube). */
export function cubeKnownHere(): boolean {
  const { webBrand, macs, lastCube, verified } = getSnapshot();
  return webBrand !== null || verified || lastCube !== null || Object.keys(macs).length > 0;
}

export function forgetLastCube() {
  if (getSnapshot().lastCube === null) return;
  write({ ...getSnapshot(), lastCube: null });
}

/** Forget one device's MAC, or every remembered MAC. */
export function forgetMac(deviceName?: string) {
  const current = getSnapshot();
  if (deviceName === undefined) {
    write({ ...current, macs: {} });
    return;
  }
  const macs = { ...current.macs };
  delete macs[deviceName];
  write({ ...current, macs });
}
