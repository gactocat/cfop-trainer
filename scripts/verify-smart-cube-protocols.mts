// Checks every smart cube protocol without a cube:
// 1. Captures of real cubes (scripts/fixtures/smart-cube, from
//    smartcube-web-bluetooth, MIT) replayed through each protocol's driver
//    and the session, against the turns and states recorded with them.
// 2. Round trips of what no capture shows (GAN Gen3, a MoYu state report,
//    QiYi's reset, a missed turn recovered from a packet's history).
// 3. The registry: names to brands and protocols, MACs from names, and the
//    model sent to analytics.
//
//   node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube-protocols.mts
import { readdirSync, readFileSync } from 'node:fs';
import { SOLVED, applyFaceTurns, applyTurn, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import type { CubeEvent, CubeProtocol } from '@/lib/smart-cube/cube-protocol';
import { startCubeSession, type CubeTrafficRecord } from '@/lib/smart-cube/cube-session';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';
import { GanGen4Cipher, SOLVED_FACELETS, parseMac, toKociembaFacelets } from '@/lib/smart-cube/gan-gen4';
import { GAN_GEN3, isValidGanGen2Packet } from '@/lib/smart-cube/gan-protocols';
import { GIIKER_TABLE, giikerPlain } from '@/lib/smart-cube/giiker';
import { gocubeFacelets } from '@/lib/smart-cube/gocube';
import { MOYU32, MOYU32_ROOT_KEY, moyuFacelets, moyuMacCandidates } from '@/lib/smart-cube/moyu32';
import { QIYI, crc16modbus, qiyiDecrypt, qiyiEncrypt, qiyiFacelets, qiyiMacCandidates, qiyiMessage, qiyiState } from '@/lib/smart-cube/qiyi';
import { CUBE_FAMILIES, CUBE_NAME_PREFIXES, analyticsModel, cubeFamily, macsToTry } from '@/lib/smart-cube/protocols';
import { packBits } from '@/lib/smart-cube/test-cube';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
}
const unhex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

interface Fixture {
  source: string;
  device: { name: string; mac?: string };
  protocol: string;
  traffic: { t: number; op: 'notify' | 'read' | 'write'; characteristic?: string; data: string }[];
  events: { t: number; type: string; move?: string; facelets?: string; batteryLevel?: number; hardwareName?: string; cubeTimestamp?: number }[];
}

/** Replay a capture through its protocol's driver; the events it gives and the writes it makes. */
async function replay(fixture: Fixture) {
  const name = fixture.device.name;
  const family = cubeFamily(name);
  if (!family) throw new Error(`no family for ${name}`);
  // Cubes whose MAC follows from the name are replayed without the capture's MAC.
  const macs = family.mac === 'name' ? macsToTry(family, name, null) : family.mac === 'none' ? [] : [fixture.device.mac!];
  const services = new Set(fixture.traffic.map((t) => t.characteristic).filter(Boolean));
  let protocol: CubeProtocol | undefined = family.protocols.find((p) => [...p.notify, ...p.write].some((c) => services.has(c.characteristic)));
  protocol ??= family.protocols[0];
  const driver = protocol.createDriver({ deviceName: name, macs });
  const events: CubeEvent[] = [];
  const traffic: CubeTrafficRecord[] = [];
  const writes: string[] = [];
  let clock = 0;
  const reads = fixture.traffic.filter((t) => t.op === 'read');
  let closed: string | null = null;
  const session = startCubeSession(protocol, family.brand, name, driver, {
    onEvent: (e) => events.push(e),
    onTraffic: (r) => traffic.push(r),
    onDisconnect: (reason) => { closed = reason; },
  }, {
    write: async (_c, data) => { writes.push(hex(data)); },
    read: async () => unhex(reads.shift()?.data ?? ''),
    close: () => {},
  }, { now: () => clock });
  session.start();
  for (const t of fixture.traffic) {
    if (t.op !== 'notify') continue;
    clock = t.t;
    session.receive(t.characteristic ?? protocol.notify[0].characteristic, unhex(t.data));
  }
  // Writes go out one at a time, after the notifications that asked for them.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { protocol, driver, events, traffic, writes, closed, connection: session.connection };
}

/** Turns as reported, and the states reported, without repeats in a row. */
const movesOf = (events: { type: string; move?: string }[]) => events.filter((e) => e.type === 'MOVE').map((e) => e.move);
const statesOf = (events: { type: string; facelets?: string }[]) =>
  events.filter((e) => e.type === 'FACELETS' && e.facelets).map((e) => e.facelets!).filter((f, i, all) => i === 0 || all[i - 1] !== f);

const dir = new URL('./fixtures/smart-cube/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const fixture = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as Fixture;
  const { protocol, events, traffic, connection, closed } = await replay(fixture);
  const label = `${file} (${fixture.device.name.trim()}, ${protocol.id})`;
  check(`${label}: protocol`, fixture.protocol.replace('gan-', '') === protocol.id || fixture.protocol.endsWith(protocol.id), fixture.protocol);
  check(`${label}: stays connected`, closed === null, closed ?? '');
  const expected = movesOf(fixture.events);
  const got = movesOf(events);
  check(`${label}: ${expected.length} turns`, JSON.stringify(got) === JSON.stringify(expected), `${got.join(' ')} vs ${expected.join(' ')}`);
  const notify = traffic.filter((r) => r.op === 'notify');
  const valid = notify.filter((r) => r.valid === true).length;
  check(`${label}: notifications read`, valid >= notify.length * 0.9, `${valid}/${notify.length}`);
  // The state follows the turns, as the store follows them, and agrees with the states reported.
  const states = statesOf(events);
  const expectedStates = statesOf(fixture.events);
  if (expectedStates.length > 0 && states.length > 0) {
    const last = states[states.length - 1];
    check(`${label}: last state`, last === expectedStates[expectedStates.length - 1], last);
  }
  let state: CubeState | null = null;
  let agree = true;
  let lastMoveSerial: number | null = null;
  for (const e of events) {
    if (e.type === 'FACELETS') {
      const reported = cubieFromFacelets(e.facelets);
      if (!reported) { agree = false; continue; }
      const s: CubeState = { cp: reported.CP, co: reported.CO, ep: reported.EP, eo: reported.EO };
      if (state && lastMoveSerial === e.serial && !stateEquals(state, s)) agree = false;
      state = s;
      lastMoveSerial = e.serial;
    } else if (e.type === 'MOVE' && state) {
      state = applyTurn(state, 'URFDLB'[e.face] as Face, e.direction ? 3 : 1);
      lastMoveSerial = e.serial;
    }
  }
  check(`${label}: turns and reported states agree`, agree);
  // Cube clocks: the time between turns as recorded.
  const times = (list: { type: string; cubeTimestamp?: number | null }[]) =>
    list.filter((e) => e.type === 'MOVE').map((e) => e.cubeTimestamp ?? null);
  const ours = times(events);
  const theirs = times(fixture.events);
  if (ours.every((t) => t !== null) && theirs.every((t) => t !== undefined && t !== null) && ours.length > 1) {
    const gaps = (a: (number | null)[]) => a.slice(1).map((t, i) => Math.round(t! - a[i]!));
    const diff = gaps(ours).map((g, i) => Math.abs(g - gaps(theirs)[i]));
    check(`${label}: cube clock between turns`, diff.every((d) => d <= 1), gaps(ours).slice(0, 6).join(','));
  } else {
    check(`${label}: no cube clock`, !connection.capabilities.cubeClock && ours.every((t) => t === null));
  }
  const hardware = events.find((e) => e.type === 'HARDWARE');
  if (fixture.events.some((e) => e.type === 'HARDWARE') && protocol.id !== 'giiker' && protocol.id !== 'gocube' && protocol.id !== 'qiyi') {
    check(`${label}: hardware report`, hardware?.type === 'HARDWARE' && !!hardware.hardwareName, hardware?.type === 'HARDWARE' ? hardware.hardwareName : 'none');
  }
  // The last level reported (the capture's client may not have reported every one).
  const battery = events.findLast((e) => e.type === 'BATTERY');
  const expectedBattery = fixture.events.findLast((e) => e.type === 'BATTERY')?.batteryLevel;
  if (expectedBattery !== undefined && protocol.id !== 'giiker') {
    check(`${label}: battery`, battery?.type === 'BATTERY' && battery.batteryLevel === expectedBattery, `${battery?.type === 'BATTERY' ? battery.batteryLevel : 'none'}`);
  }
  if (connection.mac && fixture.device.mac) check(`${label}: MAC`, connection.mac.toUpperCase() === fixture.device.mac.toUpperCase(), connection.mac);
}

// QiYi: what the app writes is what the capture's client wrote.
{
  const fixture = JSON.parse(readFileSync(new URL('qiyi-QYSC.json', dir), 'utf8')) as Fixture;
  const { writes } = await replay(fixture);
  const capturedHello = fixture.traffic.find((t) => t.op === 'write')!.data.toLowerCase();
  check('QiYi: App Hello as captured', writes[0] === capturedHello, writes[0]);
  const capturedAck = fixture.traffic.filter((t) => t.op === 'write')[2].data.toLowerCase();
  check('QiYi: acknowledgement as captured', writes.includes(capturedAck));
  check('QiYi: CRC-16/MODBUS of the description\'s example', crc16modbus(new Uint8Array([0xfe, 0x09, 0x02, 0x00, 0x02, 0x45, 0x2c])) === 0x1bef);
  // Reset: a Sync State with the solved state, which decodes back to solved.
  const plain = qiyiDecrypt(qiyiEncrypt(qiyiMessage([0x04, 0x17, 0x88, 0x8b, 0x31, ...qiyiState(SOLVED_FACELETS), 0, 0])));
  check('QiYi: Sync State is 38 bytes with the solved state', plain[1] === 38 && qiyiFacelets(plain.subarray(7, 34)) === SOLVED_FACELETS);
  check('QiYi: solved state bytes as described', hex(Uint8Array.from(qiyiState(SOLVED_FACELETS))) === '333333331311111111444444442422222222000000005055555555');
}

// QiYi: a turn missed is taken from the next State Change's history.
{
  const mac = 'CC:A3:00:00:12:34';
  const driver = QIYI.createDriver({ deviceName: 'QY-QYSC-S-1234', macs: [mac] });
  const events: CubeEvent[] = [];
  const session = startCubeSession(QIYI, 'qiyi', 'QY-QYSC-S-1234', driver, { onEvent: (e) => events.push(e), onDisconnect() {} },
    { write: async () => {}, close() {} }, { now: () => 0 });
  session.start();
  const send = (body: number[]) => session.receive(QIYI.notify[0].characteristic, qiyiEncrypt(qiyiMessage(body)));
  const ts = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  const solved = qiyiState(SOLVED_FACELETS);
  send([0x02, ...ts(1000), ...solved, 0x00, 90]);
  // R at 2000 (code 4), U at 2500 (code 8): only the second arrives, with R in its history.
  const ru = applyFaceTurns(SOLVED, 'R U');
  const afterRU = toKociembaFacelets([...ru.cp], [...ru.co], [...ru.ep], [...ru.eo]);
  const history = [...new Array(50).fill(0xff), ...ts(2000), 4];
  send([0x03, ...ts(2500), ...qiyiState(afterRU), 8, 90, ...history, 0]);
  check('QiYi: a lost turn comes back from the history', movesOf(events).join(' ') === 'R U', movesOf(events).join(' '));
  const lastFacelets = statesOf(events).at(-1);
  check('QiYi: state after the recovered turns', lastFacelets === afterRU);
}

// GAN Gen3 (GAN356 i Carry 2): no capture, so packets built from the fields the driver reads.
{
  const mac = 'AB:12:CD:34:EF:56';
  const cipher = new GanGen4Cipher(parseMac(mac)!);
  const driver = GAN_GEN3.createDriver({ deviceName: 'GANicCarry2', macs: [mac] });
  const events: CubeEvent[] = [];
  const writes: Uint8Array[] = [];
  const session = startCubeSession(GAN_GEN3, 'gan', 'GAN', driver, { onEvent: (e) => events.push(e), onDisconnect() {} },
    { write: async (_c, d) => { writes.push(cipher.decrypt(d)); }, close() {} }, { now: () => 0 });
  const send = (plain: Uint8Array) => session.receive(GAN_GEN3.notify[0].characteristic, cipher.encrypt(plain));
  const pack = (fields: [number, number][], le: number[] = []) => packBits(fields, le);
  const solvedFacelets = (serial: number) => pack([[8, 0x55], [8, 0x02], [8, 0x0e], [16, serial],
    ...[0, 1, 2, 3, 4, 5, 6].map((p) => [3, p] as [number, number]), ...new Array(8).fill([2, 0]) as [number, number][],
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => [4, p] as [number, number]), ...new Array(11).fill([1, 0]) as [number, number][]], [3]);
  const move = (serial: number, faceCode: number, direction: number, cubeTime: number) =>
    pack([[8, 0x55], [8, 0x01], [8, 0x09], [32, cubeTime], [16, serial], [2, direction], [6, faceCode]], [3, 4]);
  send(solvedFacelets(10));
  send(move(11, 32, 0, 5000)); // R
  send(move(12, 2, 1, 5200)); // U'
  check('Gen3: facelets then turns', movesOf(events).join(' ') === "R U'" && statesOf(events)[0] === SOLVED_FACELETS);
  const times = events.filter((e) => e.type === 'MOVE').map((e) => e.type === 'MOVE' && e.cubeTimestamp);
  check('Gen3: cube clock', JSON.stringify(times) === '[5000,5200]');
  // A gap asks for the history, which fills it.
  send(move(15, 8, 0, 6000)); // F, after 13 and 14 were lost
  await new Promise((resolve) => setTimeout(resolve, 0));
  check('Gen3: a gap asks for the history', writes.some((w) => w[0] === 0x68 && w[1] === 0x03));
  // History, newest first from serial 14: 14 = L (code 4), 13 = D (code 0): 4-bit entries [3-bit face, direction].
  send(pack([[8, 0x55], [8, 0x06], [8, 0x02], [8, 14], [3, 4], [1, 0], [3, 0], [1, 0]]));
  check('Gen3: recovered turns in order', movesOf(events).join(' ') === "R U' D L F", movesOf(events).join(' '));
  send(pack([[8, 0x55], [8, 0x10], [8, 0x01], [8, 77]]));
  check('Gen3: battery', events.some((e) => e.type === 'BATTERY' && e.batteryLevel === 77));
}

// Gen2 packet check: noise from a wrong MAC fails it most of the time.
{
  const right = new GanGen4Cipher(parseMac('E4:E0:99:D4:EB:3C')!);
  const wrong = new GanGen4Cipher(parseMac('E4:E0:99:D4:EB:3D')!);
  const fixture = JSON.parse(readFileSync(new URL('gan-gen2-GAN12ui.json', dir), 'utf8')) as Fixture;
  const notes = fixture.traffic.filter((t) => t.op === 'notify').map((t) => unhex(t.data));
  const okRight = notes.filter((n) => isValidGanGen2Packet(right.decrypt(n))).length;
  const okWrong = notes.filter((n) => isValidGanGen2Packet(wrong.decrypt(n))).length;
  check('Gen2: the right MAC reads the packets, a wrong one mostly not', okRight === notes.length && okWrong < notes.length / 2, `${okRight}, ${okWrong} of ${notes.length}`);
}

// MoYu: a state report built from a state reads back as that state; MACs are tried in turn.
{
  const ring = [0, 1, 2, 3, 5, 6, 7, 8];
  const base: Record<string, number> = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 };
  const report = (facelets: string, serial: number) => {
    let bits = '10100011';
    for (const face of 'FBUDLR') for (const k of ring) bits += 'FBUDLR'.indexOf(facelets[base[face] + k]).toString(2).padStart(3, '0');
    bits += serial.toString(2).padStart(8, '0');
    return Uint8Array.from(bits.padEnd(160, '0').match(/.{8}/g)!, (b) => parseInt(b, 2));
  };
  const scrambled = applyFaceTurns(SOLVED, "R U2 F' L D B2 R' U");
  const facelets = toKociembaFacelets([...scrambled.cp], [...scrambled.co], [...scrambled.ep], [...scrambled.eo]);
  check('MoYu: a state report reads back', moyuFacelets(report(facelets, 3)) === facelets);
  check('MoYu: the solved report of the captures is solved', moyuFacelets(unhex('a30000002492494924926db6db924924b6db6d08')) === SOLVED_FACELETS);
  // The cube answers only the second MAC tried.
  const macs = moyuMacCandidates('WCU_MY32_A388');
  const real = new GanGen4Cipher(parseMac(macs[1])!, MOYU32_ROOT_KEY);
  const driver = MOYU32.createDriver({ deviceName: 'WCU_MY32_A388', macs });
  const writes: string[] = [];
  const timers: (() => void)[] = [];
  let closed = false;
  const events: CubeEvent[] = [];
  const session = startCubeSession(MOYU32, 'moyu', 'WCU_MY32_A388', driver, { onEvent: (e) => events.push(e), onDisconnect: () => { closed = true; } },
    { write: async (_c, d) => { writes.push(hex(d)); }, close() {} }, { now: () => 0 });
  const originalSetTimeout = globalThis.setTimeout;
  (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => { timers.push(fn); return 0; };
  session.start();
  timers.shift()?.();
  (globalThis as { setTimeout: unknown }).setTimeout = originalSetTimeout;
  await new Promise((r) => originalSetTimeout(r, 0));
  check('MoYu: greets with one MAC after another', writes.length === 2 && writes[0] !== writes[1]);
  const info = new Uint8Array(20);
  info.set([0xa1, ...Buffer.from('WCU_MY32'), 2, 1, 2, 7]);
  session.receive(MOYU32.notify[0].characteristic, real.encrypt(info));
  check('MoYu: the MAC the cube answered is the one kept', session.connection.mac === macs[1] && !closed, session.connection.mac);
  check('MoYu: its model', events.some((e) => e.type === 'HARDWARE' && e.hardwareName === 'WCU_MY32'));
}

// Giiker: the table undoes the obscuring of every captured state.
{
  const fixture = JSON.parse(readFileSync(new URL('giiker-i3SE.json', dir), 'utf8')) as Fixture;
  const raw = fixture.traffic.filter((t) => t.op === 'notify' && t.characteristic?.includes('aadc')).map((t) => unhex(t.data));
  check('Giiker: the captures are obscured', raw.every((r) => r[18] === 0xa7));
  check('Giiker: the table has the 33 entries the offsets reach', GIIKER_TABLE.length === 33);
  const shifted = GIIKER_TABLE.map((v) => (v + 128) & 0xff);
  check('Giiker: adding 128 to every entry changes nothing', raw.every((r) => hex(giikerPlain(r)) === hex(giikerPlain(r, shifted))));
}

// GoCube: the solved state message reads as solved.
{
  const payload = new Uint8Array(60);
  for (let f = 0; f < 6; f++) payload.fill(f, f * 9, f * 9 + 9);
  check('GoCube: solved state message', gocubeFacelets(payload) === SOLVED_FACELETS);
}

// Facelets back to pieces, for random states.
{
  let ok = 0;
  const faces: Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
  for (let i = 0; i < 500; i++) {
    let s = SOLVED;
    for (let k = 0; k < 25; k++) s = applyTurn(s, faces[Math.floor(Math.random() * 6)], 1 + Math.floor(Math.random() * 3));
    const facelets = toKociembaFacelets([...s.cp], [...s.co], [...s.ep], [...s.eo]);
    const back = cubieFromFacelets(facelets);
    if (back && stateEquals({ cp: back.CP, co: back.CO, ep: back.EP, eo: back.EO }, s)) ok++;
  }
  check('facelets to pieces on 500 random states', ok === 500, `${ok}`);
  check('facelets that are no cube are refused', cubieFromFacelets(SOLVED_FACELETS.replace('UUU', 'UUR')) === null);
}

// The registry.
{
  const family = (name: string) => { const f = cubeFamily(name); return f ? `${f.brand}:${f.protocols.map((p) => p.id).join('/')}` : null; };
  const cases: [string, string | null][] = [
    ['GANi4_A26E', 'gan:gen4/gen3/gen2'], ['GAN12uiFp-753', 'gan:gen4/gen3/gen2'], ['MG3AI-1234', 'gan:gen4/gen3/gen2'],
    ['AiCube-1234', 'moyu:gen2'], ['WCU_MY32_A388', 'moyu:moyu32'], ['QY-QYSC-S-A0E6', 'qiyi:qiyi'],
    ['XMD-TornadoV4-i-034C', 'qiyi:qiyi'], ['Giiker i3SE', 'giiker:giiker'], ['GiC12345', 'giiker:giiker'],
    ['Mi Smart Magic Cube', 'giiker:giiker'], ['GoCube_1234', 'gocube:gocube'], ['Rubiks Connected', 'gocube:gocube'],
    ['Some speaker', null], ['', null],
  ];
  for (const [name, expected] of cases) check(`family of "${name}"`, family(name) === expected, String(family(name)));
  check('every family has a name prefix in the browser filter', CUBE_FAMILIES.every((f) => f.prefixes.every((p) => CUBE_NAME_PREFIXES.includes(p))));
  check('MoYu MACs from the name', moyuMacCandidates('WCU_MY33_AF9E')[0] === 'CF:30:16:02:AF:9E' && moyuMacCandidates('WCU_MY32_A388')[0] === 'CF:30:16:00:A3:88');
  check('QiYi MACs from the name', qiyiMacCandidates('QY-QYSC-S-A0E6       ')[0] === 'CC:A3:00:00:A0:E6' && qiyiMacCandidates('XMD-TornadoV4-i-034C ')[0] === 'CC:A6:00:00:03:4C');
  check('a typed MAC comes first', macsToTry(cubeFamily('WCU_MY32_A388')!, 'WCU_MY32_A388', 'AA:BB:CC:DD:EE:FF').join() === 'AA:BB:CC:DD:EE:FF');
  check('a GAN cube does not guess its MAC', macsToTry(cubeFamily('GANi4_A26E')!, 'GANi4_A26E', null).length === 0);
  const models: [string, string | null, string | null, string | null][] = [
    ['gen4', 'GANi4', 'GANi4_A26E', 'GANi4'], ['gen2', 'GANuiB3C', 'GAN12ui--B3C', 'GAN12ui'], ['gen2', 'uiFp 753', 'GAN12uiFp-753', 'GAN12uiFp'],
    ['moyu32', 'WCU_MY32', 'WCU_MY32_A388', 'WCU_MY32'], ['qiyi', 'QiYi AI Smart Cube', 'QY-QYSC-S-A0E6', 'QiYi AI Smart Cube'],
    ['gocube', "Rubik's Connected", 'Rubiks Connected', "Rubik's Connected"],
  ];
  for (const [protocol, hardware, device, expected] of models) {
    check(`analytics model for ${device}`, analyticsModel(protocol, hardware, device) === expected, String(analyticsModel(protocol, hardware, device)));
  }
}

console.log(failures === 0 ? 'All smart cube protocol checks passed' : `${failures} smart cube protocol checks FAILED`);
process.exit(failures === 0 ? 0 : 1);
