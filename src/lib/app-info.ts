// The iOS app's own details (NativeBridge.appInfo): its version and build,
// the iOS version and the device's model. Read once. A build before 1.1 has
// no appInfo; its version then comes from @capacitor/app, the rest unknown.
// Null on the website.

import { isNativeApp, NativeBridge, type NativeAppInfo } from '@/lib/native';

let info: Promise<NativeAppInfo | null> | null = null;

export function appInfo(): Promise<NativeAppInfo | null> {
  info ??= read();
  return info;
}

async function read(): Promise<NativeAppInfo | null> {
  if (!isNativeApp()) return null;
  try {
    return await NativeBridge.appInfo();
  } catch {
    try {
      const { App } = await import('@capacitor/app');
      const { version, build } = await App.getInfo();
      return { version, build, osVersion: '', model: '', debug: false };
    } catch {
      return null;
    }
  }
}
