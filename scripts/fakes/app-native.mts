// A stand-in for the apps' native side in a browser, for the checks that open the
// apps' web files there (verify-app-sign-in.mts, verify-android-words.mts, verify-app-errors.mts).

export type Platform = 'android' | 'ios';
/** What stands in for the phone's Bluetooth: `window.ble`, to be changed as a check goes. */
export interface FakeBle {
  le: boolean; locationToScan: boolean; locationAllowed: boolean; locationOn: boolean; allowed: boolean; on: boolean;
  /** A GoCube nearby, by its address and name, and whether it lets the phone connect. */
  cube?: { deviceId: string; name: string; connects: boolean };
}

/**
 * The app's native side: stored values, the network, links that open the app
 * and the sheets for signing in (`window.sheet`); and with `ble` its Bluetooth,
 * where nothing is nearby but `ble.cube`: a GoCube that is solved and answers as
 * gocube-page.mts's does. It is run in the page, so it uses nothing from here.
 */
export function native({ platform, launch = null, oldWebView = false, ble = null, version = '1.0' }: { platform: Platform; launch?: string | null; oldWebView?: boolean; ble?: FakeBle | null; version?: string }) {
  const w = window as unknown as Record<string, unknown>;
  type Ask = { key: string; value: string; eventName?: string; deviceId?: string; service?: string; characteristic?: string };
  const NATIVE = 'native:';
  const opened: ((event: { url: string }) => void)[] = [];
  w.openLink = (url: string) => { opened.forEach((call) => call({ url })); };
  w.ble = ble;
  const phone = () => w.ble as FakeBle;
  /** Who listens to the Bluetooth plugin, by the event's name. */
  const heard: Record<string, (event: object) => void> = {};
  const tell = (event: string, what: object) => { setTimeout(() => heard[event]?.(what), 0); };
  const GOCUBE = { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e', notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e' };
  /** A message of the cube's, in the plugin's hex. */
  const message = (type: number, payload: number[]) => {
    const body = [0x2a, payload.length + 4, type, ...payload];
    return [...body, body.reduce((a, b) => a + b, 0) & 0xff, 0x0d, 0x0a].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const answers: Record<string, (o: Ask) => unknown> = {
    'NativeBridge.get': ({ key }) => ({ value: localStorage.getItem(key) }), 'NativeBridge.set': ({ key, value }) => { localStorage.setItem(key, value); }, 'NativeBridge.remove': ({ key }) => { localStorage.removeItem(key); }, 'NativeBridge.sideStrip': () => ({ strip: null }),
    // The app says so once it knows whose data it shows: the start's screen goes then (NativeShell).
    'NativeBridge.ready': () => { w.appReady = true; },
    'NativeBridge.appInfo': () => ({ version, build: '1', osVersion: '12', model: 'stand-in', debug: false }),
    'NativeBridge.signInWithGoogle': (o) => (w.sheet as (kind: string, o: Ask) => unknown)('google', o), 'NativeBridge.signInWithApple': (o) => (w.sheet as (kind: string, o: Ask) => unknown)('apple', o),
    'NativeBridge.forgetGoogle': () => { w.forgotten = Number(w.forgotten ?? 0) + 1; },
    'Preferences.get': ({ key }) => ({ value: localStorage.getItem(NATIVE + key) }), 'Preferences.set': ({ key, value }) => { localStorage.setItem(NATIVE + key, value); }, 'Preferences.remove': ({ key }) => { localStorage.removeItem(NATIVE + key); },
    'Preferences.keys': () => ({ keys: Object.keys(localStorage).filter((k) => k.startsWith(NATIVE)).map((k) => k.slice(NATIVE.length)) }),
    'Network.getStatus': () => ({ connected: true, connectionType: 'wifi' }), 'App.getState': () => ({ isActive: true }), 'App.getLaunchUrl': () => (launch ? { url: launch } : undefined),
    'NativeBridge.bluetoothSupport': () => { const { le, locationToScan, locationAllowed, locationOn } = phone(); return { le, locationToScan, locationAllowed, locationOn }; },
    'BluetoothLe.initialize': () => { if (!phone().allowed) throw new Error('Permission denied.'); }, 'BluetoothLe.isEnabled': () => ({ value: phone().on }),
    'BluetoothLe.getDevices': () => ({ devices: [] }), 'BluetoothLe.getConnectedDevices': () => ({ devices: [] }),
    'BluetoothLe.requestLEScan': () => { const { cube } = phone(); if (cube) tell('onScanResult', { device: { deviceId: cube.deviceId, name: cube.name }, localName: cube.name, rssi: -40 }); },
    'BluetoothLe.connect': () => { if (!phone().cube?.connects) throw new Error('Connection failed.'); },
    'BluetoothLe.getServices': () => ({ services: [{ uuid: GOCUBE.service, characteristics: [
      { uuid: GOCUBE.write, properties: { write: true, writeWithoutResponse: true, notify: false }, descriptors: [] }, { uuid: GOCUBE.notify, properties: { write: false, writeWithoutResponse: false, notify: true }, descriptors: [] }] }] }),
    'BluetoothLe.write': ({ deviceId, value }) => {
      const said = value.startsWith('32') ? message(0x05, [64]) : value.startsWith('33') ? message(0x02, [0, 1, 2, 3, 4, 5].flatMap((colour) => Array<number>(9).fill(colour))) : null;
      if (said) tell(`notification|${deviceId}|${GOCUBE.service}|${GOCUBE.notify}`, { value: said });
    },
  };
  const plugin = (name: string, methods: string[]) => ({ name, methods: [...methods.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] });
  if (platform === 'android') w.androidBridge = { postMessage() {} };
  else w.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  w.Capacitor = {
    PluginHeaders: [plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo', 'signInWithGoogle', 'signInWithApple', 'forgetGoogle', ...(ble ? ['bluetoothSupport'] : [])]), plugin('Preferences', ['get', 'set', 'remove', 'keys', 'clear']), plugin('Network', ['getStatus']), plugin('App', ['getLaunchUrl', 'getState', 'getInfo']),
      ...(ble ? [plugin('BluetoothLe', ['initialize', 'isEnabled', 'getDevices', 'getConnectedDevices', 'requestLEScan', 'stopLEScan', 'connect', 'disconnect', 'getServices', 'startNotifications', 'stopNotifications', 'read', 'write', 'writeWithoutResponse', 'requestConnectionPriority', 'openAppSettings'])] : [])],
    nativePromise: async (name: string, method: string, options: Ask) => {
      await new Promise((r) => setTimeout(r, 10));
      const answer = await answers[`${name}.${method}`]?.(options) as { refused?: boolean; code?: string | null; said?: string } | undefined;
      if (answer?.refused) throw Object.assign(new Error('refused'), { ...(answer.code ? { code: answer.code } : {}), data: { said: answer.said } });
      return answer ?? (name === 'App' ? undefined : {});
    },
    nativeCallback: (name: string, _: string, options: Ask, call: (v: object) => void) => {
      if (name === 'App' && options?.eventName === 'appUrlOpen') opened.push(call as (event: { url: string }) => void);
      if (name === 'BluetoothLe' && options?.eventName) heard[options.eventName] = call;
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
