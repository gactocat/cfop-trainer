import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { BluetoothSupport } from '@/lib/smart-cube/android-bluetooth';

export const isNativeApp = () => Capacitor.isNativePlatform();
/** Which of its three builds this is running as. */
export type AppPlatform = 'web' | 'ios' | 'android';
export const appPlatform = (): AppPlatform => {
  if (!isNativeApp()) return 'web';
  return Capacitor.getPlatform() === 'android' ? 'android' : 'ios';
};
export const isAndroidApp = () => appPlatform() === 'android';
export const NATIVE_AUTH_REDIRECT = 'cfoptrainer://auth/callback';

interface NativeBridgePlugin {
  get({ key }: { key: string }): Promise<{ value: string | null }>;
  set({ key, value }: { key: string; value: string }): Promise<void>;
  remove({ key }: { key: string }): Promise<void>;
  keepAwake({ enabled }: { enabled: boolean }): Promise<void>;
  setAppearance({ theme }: { theme: 'light' | 'dark' | 'system' }): Promise<void>;
  ready(): Promise<void>;
  // iPhone Duo's side strip (lib/side-strip.ts), null where there is none.
  sideStrip(): Promise<{ strip: unknown }>;
  addListener(event: 'sideStrip', listener: (event: { strip: unknown }) => void): Promise<PluginListenerHandle>;
  // Rejected with code `canceled` when the person closes the sheet; Android's Google sign-in also with
  // `no-account` and `unavailable`, and what the system said in `data` (GoogleSignIn.java).
  signInWithApple({ nonce }: { nonce: string }): Promise<{ idToken: string; authorizationCode?: string }>;
  signInWithGoogle({ clientId, nonce }: { clientId: string; nonce: string }): Promise<{ idToken: string }>;
  // Android only: signed out, Google's sheet asks which account again.
  forgetGoogle(): Promise<void>;
  // Not in builds before 1.1 (lib/app-info.ts).
  appInfo(): Promise<NativeAppInfo>;
  requestReview(): Promise<void>;
  openAppStore(): Promise<void>;
  // Android only: what a scan needs there (smart-cube/android-bluetooth.ts).
  bluetoothSupport(): Promise<BluetoothSupport>;
  debugLog({ message }: { message: string }): Promise<void>;
}

/** What NativeBridge.appInfo answers; the last four in a debug build only. */
export interface NativeAppInfo {
  version: string;
  build: string;
  osVersion: string;
  model: string;
  debug: boolean;
  configUrl?: string | null;
  testError?: string | null;
  reviewSeed?: string | null;
}

export const NativeBridge = registerPlugin<NativeBridgePlugin>('NativeBridge');
export const nativeSessionStorage = {
  getItem: async (key: string) => (await NativeBridge.get({ key })).value,
  setItem: async (key: string, value: string) => { await NativeBridge.set({ key, value }); },
  removeItem: async (key: string) => { await NativeBridge.remove({ key }); },
};

export function authRedirectUrl() {
  return isNativeApp() ? NATIVE_AUTH_REDIRECT : `${window.location.origin}/account`;
}
