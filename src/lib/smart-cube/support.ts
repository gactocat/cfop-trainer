// Whether this environment can connect a smart cube, and if not, why. The iOS
// app connects through its Bluetooth plugin; browsers need Web Bluetooth.
// Pure so it can be tested with sample user agents.

export type SmartCubeUnsupported = 'ios' | 'insecure' | 'firefox' | 'safari' | 'browser';

export interface SupportEnvironment {
  hasBluetooth: boolean;
  secureContext: boolean;
  userAgent: string;
  maxTouchPoints: number;
  nativeApp: boolean;
}

export function smartCubeUnsupported(env: SupportEnvironment): SmartCubeUnsupported | null {
  // The iOS app's WebView has no Web Bluetooth, but the app has a native transport.
  if (env.nativeApp) return null;
  // Some iOS browsers (Bluefy) add Web Bluetooth themselves, so check it first.
  if (env.hasBluetooth) return env.secureContext ? null : 'insecure';
  const ua = env.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && env.maxTouchPoints > 1)) return 'ios';
  if (!env.secureContext) return 'insecure';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\//.test(ua)) return 'safari';
  return 'browser';
}

/** The system whose steps turn Bluetooth on, for the guide shown when it is off. */
export type BluetoothOs = 'windows' | 'macos' | 'android' | 'chromeos' | 'linux' | 'other';

/** The system from the user agent (and its client hints' platform, where the browser has them). */
export function bluetoothOs(userAgent: string, platform = ''): BluetoothOs {
  const both = `${platform} ${userAgent}`;
  if (/Android/i.test(both)) return 'android';
  if (/CrOS|Chrome OS/i.test(both)) return 'chromeos';
  if (/Windows/i.test(both)) return 'windows';
  if (/Macintosh|Mac OS X|macOS/i.test(both)) return 'macos';
  if (/Linux/i.test(both)) return 'linux';
  return 'other';
}

/**
 * Whether Chrome's "Bluetooth off" means no adapter on this system. Chrome
 * reports off (getAvailability() false, or "Bluetooth adapter not
 * available") only when it finds no adapter (`IsPresent()`); an adapter that
 * is merely switched off is present, and Chrome's chooser asks to turn it on
 * itself. On Windows, Linux and ChromeOS that is a computer without
 * Bluetooth (or with it disabled in the system). A Mac's adapter is absent
 * while switched off, and every Mac and Android phone has one, so there it
 * means off.
 */
export const offMeansNoAdapter = (os: BluetoothOs): boolean => os !== 'macos' && os !== 'android';
