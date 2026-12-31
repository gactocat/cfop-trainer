// A stand-in for the apps' native side in a browser, for the checks that open the
// apps' web files there (verify-app-sign-in.mts, verify-android-words.mts).

export type Platform = 'android' | 'ios';
/** What stands in for the phone's Bluetooth: `window.ble`, to be changed as a check goes. */
export interface FakeBle { le: boolean; locationToScan: boolean; locationAllowed: boolean; locationOn: boolean; allowed: boolean; on: boolean }

/**
 * The app's native side: stored values, the network, links that open the app
 * and the sheets for signing in (`window.sheet`); and with `ble` its Bluetooth,
 * where nothing is ever nearby. It is run in the page, so it uses nothing from here.
 */
export function native({ platform, launch = null, oldWebView = false, ble = null }: { platform: Platform; launch?: string | null; oldWebView?: boolean; ble?: FakeBle | null }) {
  const w = window as unknown as Record<string, unknown>;
  type Ask = { key: string; value: string; eventName?: string };
  const NATIVE = 'native:';
  const opened: ((event: { url: string }) => void)[] = [];
  w.openLink = (url: string) => { opened.forEach((call) => call({ url })); };
  w.ble = ble;
  const phone = () => w.ble as FakeBle;
  const answers: Record<string, (o: Ask) => unknown> = {
    'NativeBridge.get': ({ key }) => ({ value: localStorage.getItem(key) }), 'NativeBridge.set': ({ key, value }) => { localStorage.setItem(key, value); }, 'NativeBridge.remove': ({ key }) => { localStorage.removeItem(key); }, 'NativeBridge.sideStrip': () => ({ strip: null }),
    'NativeBridge.appInfo': () => ({ version: '1.0', build: '1', osVersion: '12', model: 'stand-in', debug: false }),
    'NativeBridge.signInWithGoogle': (o) => (w.sheet as (kind: string, o: Ask) => unknown)('google', o), 'NativeBridge.signInWithApple': (o) => (w.sheet as (kind: string, o: Ask) => unknown)('apple', o),
    'NativeBridge.forgetGoogle': () => { w.forgotten = Number(w.forgotten ?? 0) + 1; },
    'Preferences.get': ({ key }) => ({ value: localStorage.getItem(NATIVE + key) }), 'Preferences.set': ({ key, value }) => { localStorage.setItem(NATIVE + key, value); }, 'Preferences.remove': ({ key }) => { localStorage.removeItem(NATIVE + key); },
    'Preferences.keys': () => ({ keys: Object.keys(localStorage).filter((k) => k.startsWith(NATIVE)).map((k) => k.slice(NATIVE.length)) }),
    'Network.getStatus': () => ({ connected: true, connectionType: 'wifi' }), 'App.getState': () => ({ isActive: true }), 'App.getLaunchUrl': () => (launch ? { url: launch } : undefined),
    'NativeBridge.bluetoothSupport': () => { const { le, locationToScan, locationAllowed, locationOn } = phone(); return { le, locationToScan, locationAllowed, locationOn }; },
    'BluetoothLe.initialize': () => { if (!phone().allowed) throw new Error('Permission denied.'); }, 'BluetoothLe.isEnabled': () => ({ value: phone().on }),
    'BluetoothLe.getDevices': () => ({ devices: [] }), 'BluetoothLe.getConnectedDevices': () => ({ devices: [] }),
  };
  const plugin = (name: string, methods: string[]) => ({ name, methods: [...methods.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] });
  if (platform === 'android') w.androidBridge = { postMessage() {} };
  else w.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  w.Capacitor = {
    PluginHeaders: [plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo', 'signInWithGoogle', 'signInWithApple', 'forgetGoogle', ...(ble ? ['bluetoothSupport'] : [])]), plugin('Preferences', ['get', 'set', 'remove', 'keys', 'clear']), plugin('Network', ['getStatus']), plugin('App', ['getLaunchUrl', 'getState', 'getInfo']),
      ...(ble ? [plugin('BluetoothLe', ['initialize', 'isEnabled', 'getDevices', 'getConnectedDevices', 'requestLEScan', 'stopLEScan', 'disconnect', 'openAppSettings'])] : [])],
    nativePromise: async (name: string, method: string, options: Ask) => {
      await new Promise((r) => setTimeout(r, 10));
      const answer = await answers[`${name}.${method}`]?.(options) as { refused?: boolean; code?: string | null; said?: string } | undefined;
      if (answer?.refused) throw Object.assign(new Error('refused'), { ...(answer.code ? { code: answer.code } : {}), data: { said: answer.said } });
      return answer ?? (name === 'App' ? undefined : {});
    },
    nativeCallback: (name: string, _: string, options: Ask, call: (v: object) => void) => {
      if (name === 'App' && options?.eventName === 'appUrlOpen') opened.push(call as (event: { url: string }) => void);
      return '0';
    },
  };
  if (!oldWebView) return;
  // Before Chromium 130 an address of a scheme it does not know had no host: all after the colon was its path.
  const { URL: Real } = window;
  w.URL = class extends Real {
    constructor(url: string | URL, base?: string | URL) {
      super(url, base);
      if (this.protocol === 'cfoptrainer:') Object.defineProperties(this, { host: { value: '' }, pathname: { value: `//${super.host}${super.pathname}` } });
    }
  };
}
