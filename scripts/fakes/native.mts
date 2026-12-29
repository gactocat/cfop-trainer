// Stand-in for @/lib/native in the checks: whether the store runs as an app,
// and as which, are switches the check sets, so one process can try them all.
type Switches = { __cfopNative?: boolean; __cfopAndroid?: boolean };
export const isNativeApp = () => (globalThis as Switches).__cfopNative === true;
export const appPlatform = () => (!isNativeApp() ? 'web' : (globalThis as Switches).__cfopAndroid === true ? 'android' : 'ios');
export const isAndroidApp = () => appPlatform() === 'android';
// The rest of the module, unused by the checks but imported through the store.
export const NATIVE_AUTH_REDIRECT = 'cfoptrainer://auth/callback';
const kept = new Map<string, string>();
export const NativeBridge = {
  get: async ({ key }: { key: string }) => ({ value: kept.get(key) ?? null }),
  set: async ({ key, value }: { key: string; value: string }) => { kept.set(key, value); },
  remove: async ({ key }: { key: string }) => { kept.delete(key); },
  keepAwake: async () => {},
  setAppearance: async () => {},
  ready: async () => {},
  bluetoothSupport: async () => ({ le: true, locationToScan: false, locationAllowed: true, locationOn: true, ...(globalThis as { __cfopSupport?: object }).__cfopSupport }),
};
export const nativeSessionStorage = {
  getItem: async (key: string) => kept.get(key) ?? null,
  setItem: async (key: string, value: string) => { kept.set(key, value); },
  removeItem: async (key: string) => { kept.delete(key); },
};
export const authRedirectUrl = () => (isNativeApp() ? NATIVE_AUTH_REDIRECT : `${(globalThis as { location?: { origin: string } }).location?.origin ?? ''}/account`);
