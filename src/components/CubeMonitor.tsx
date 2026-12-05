'use client';

import { useRouter } from 'next/navigation';
import { memo, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useSmartCube, useSmartCubeSettings } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import { openAppDialog } from '@/lib/app-dialog';
import * as monitor from '@/lib/dev-mode/cube-monitor';
import type { MonitorPacket, MonitorSnapshot, MonitorTurn } from '@/lib/dev-mode/cube-monitor';
import { isNativeApp } from '@/lib/native';
import { SOLVED, stateEquals } from '@/lib/smart-cube/cube-state';
import { DEVICE_INFO_CHARACTERISTICS, macCandidatesFromDeviceInfo, type DeviceInfoValue } from '@/lib/smart-cube/device-info';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { readEachTurn } from '@/lib/smart-cube/slice-moves';
import {
  connectChosen, connectLast, disconnect, hasChosenDevice, markSolved, requestBattery,
  type SmartCubeSnapshot,
} from '@/lib/smart-cube-store';
import { connectTestCube } from '@/lib/test-cube-store';
import { BatteryLevel } from './BatteryLevel';
import { Figure, Figures } from './Figure';
import { cubeStatusKey } from './SmartCubePanel';
import { buttonClass, BluetoothIcon, Icon, Panel, SettingRow, SettingsGroup } from './ui';
import { VirtualCube, type CubeGuide } from './VirtualCube';

// Developer mode's cube monitor (/cube-monitor): the connected smart cube as
// it talks to the app, for trying a new cube or looking into a fault. Only
// while developer mode is on; the turns and packets come from
// lib/dev-mode/cube-monitor.ts, which DevMode starts with the mode, so a
// connection made before opening the page is here too. Nothing is saved or
// sent; the log leaves only by Copy log.

const BRAND: Record<string, string> = { gan: 'GAN', moyu: 'MoYu', qiyi: 'QiYi', giiker: 'Giiker', gocube: 'GoCube' };
const PROTOCOL: Record<string, string> = {
  gen2: 'GAN Gen2', gen3: 'GAN Gen3', gen4: 'GAN Gen4', moyu32: 'MoYu32', qiyi: 'QiYi', giiker: 'Giiker', gocube: 'GoCube',
};

const MONO = 'font-mono tabular-nums';
const DASH = '—';
const SCROLL_BOX = 'h-80 overflow-auto overscroll-contain rounded-xl border border-zinc-200 bg-surface dark:border-zinc-800';

const PULSE_ICON = <Icon><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></Icon>;
const COMPASS_ICON = <Icon><circle cx="12" cy="12" r="10" /><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z" /></Icon>;
const LIST_ICON = <Icon><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></Icon>;
const BYTES_ICON = <Icon><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m6 9 3 3-3 3M11 15h7" /></Icon>;

/** performance.now() as the time of day, to the millisecond: 12:34:56.789. */
function clockTime(t: number): string {
  const date = new Date(performance.timeOrigin + t);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** The same, seconds only, for the turns' narrow column: 56.789 (Copy log has the whole time). */
const shortClockTime = (t: number) => clockTime(t).slice(6);

function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** A signed value of fixed width: +0.123, −0.123. */
const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(3)}`;
/** Hex in bytes: "a1 b2 c3". */
const bytes = (hex: string) => hex.toLowerCase().replace(/(..)(?!$)/g, '$1 ');
const shortUuid = (uuid?: string) => (uuid ? uuid.slice(0, 8) : '');

/** performance.now(), again every second while mounted. */
function useNow(): number {
  const [now, setNow] = useState(() => (typeof performance === 'undefined' ? 0 : performance.now()));
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

type Status = 'connected' | 'reconnecting' | 'connecting' | 'disconnected' | 'idle';
function statusOf(cube: SmartCubeSnapshot): Status {
  if (cube.status === 'connected') return cube.reconnecting ? 'reconnecting' : 'connected';
  if (cube.status === 'idle') return cube.problem ? 'disconnected' : 'idle';
  return 'connecting';
}
const STATUS_TONE: Record<Status, string> = {
  connected: 'text-emerald-700 dark:text-emerald-300',
  reconnecting: 'text-amber-700 dark:text-amber-300',
  connecting: 'text-zinc-700 dark:text-zinc-300',
  disconnected: 'text-rose-700 dark:text-rose-300',
  idle: 'text-zinc-500 dark:text-zinc-400',
};

function Value({ children }: { children: ReactNode }) {
  return <span className={`min-w-0 truncate text-right text-sm ${MONO}`}>{children}</span>;
}

function ConnectionPanel({ cube, live, now }: { cube: SmartCubeSnapshot; live: MonitorSnapshot; now: number }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const status = statusOf(cube);
  const connected = cube.status === 'connected';
  const link = cube.link;
  const hw = cube.hardware;
  const features = link ? [
    t(link.capabilities.cubeClock ? 'cubeMonitor.feature.clock' : 'cubeMonitor.feature.noClock'),
    t(link.capabilities.reset ? 'cubeMonitor.feature.reset' : 'cubeMonitor.feature.noReset'),
    t(link.capabilities.streams ? 'cubeMonitor.feature.streams' : 'cubeMonitor.feature.asked'),
    ...(hw?.gyroSupported == null ? [] : [t(hw.gyroSupported ? 'cubeMonitor.feature.gyro' : 'cubeMonitor.feature.noGyro')]),
  ].join(' · ') : DASH;
  const reported = (value: string | null | undefined) => (!connected ? DASH : value || (hw ? t('cubeMonitor.notReported') : DASH));
  const run = (action: () => Promise<unknown> | void) => async () => {
    setBusy(true);
    try { await action(); } finally { setBusy(false); }
  };
  const native = isNativeApp();
  const reconnect = () => (native ? connectLast() : connectChosen());
  const canReconnect = cube.status === 'idle' && (native || hasChosenDevice());
  const sm = (variant: Parameters<typeof buttonClass>[0]) => buttonClass(variant, 'sm');
  return (
    <Panel title={t('cubeMonitor.connection')} icon={<BluetoothIcon />} className="min-w-0">
      <div data-ui="CubeMonitor.connection" className="space-y-3">
        <Figures fill className="rounded-xl border border-zinc-200 bg-surface py-2.5 dark:border-zinc-800">
          <Figure size="sm" label={t('cubeMonitor.connectedFor')} value={cube.connectedAt === null ? DASH : duration(now - cube.connectedAt)} />
          <Figure size="sm" label={t('cubeMonitor.battery')}
            value={connected && cube.battery !== null ? <BatteryLevel level={cube.battery} /> : DASH} />
          <Figure size="sm" label={t('cubeMonitor.turnCount')} value={cube.connectedAt === null ? DASH : String(live.turnCount)} />
          <Figure size="sm" label={t('cubeMonitor.packetCount')} value={String(live.packetCount)} />
        </Figures>
        <SettingsGroup>
          <SettingRow label={t('cubeMonitor.status')} detail={status === 'connected' ? '\u00a0' : t(cubeStatusKey(cube))}>
            <span data-ui="CubeMonitor.status" className={`text-sm font-medium ${STATUS_TONE[status]}`}>{t(`cubeMonitor.status.${status}`)}</span>
          </SettingRow>
          <SettingRow label={t('cubeMonitor.batteryAt')}>
            <Value>{connected && cube.batteryAt !== null ? t('cubeMonitor.ago', { seconds: Math.max(0, Math.round((now - cube.batteryAt) / 1000)) }) : DASH}</Value>
          </SettingRow>
          <SettingRow label={t('cubeMonitor.name')}><Value>{cube.deviceName?.trim() || DASH}</Value></SettingRow>
          <SettingRow label={t('cubeMonitor.brand')}>
            <Value>{link ? BRAND[link.brand] ?? link.brand : cube.virtual ? 'GAN' : DASH}</Value>
          </SettingRow>
          <SettingRow label={t('cubeMonitor.protocol')}><Value>{link ? PROTOCOL[link.protocol] ?? link.protocol : DASH}</Value></SettingRow>
          <SettingRow label={t('cubeMonitor.model')}><Value>{reported(cube.model)}</Value></SettingRow>
          <SettingRow label={t('cubeMonitor.mac')}>
            <Value>{link ? link.mac || t('cubeMonitor.notNeeded') : DASH}</Value>
          </SettingRow>
          <SettingRow label={t('cubeMonitor.firmware')}><Value>{reported(cube.firmware)}</Value></SettingRow>
          <SettingRow label={t('cubeMonitor.hardware')}><Value>{reported(hw?.hardwareVersion)}</Value></SettingRow>
          <SettingRow label={t('cubeMonitor.productDate')}><Value>{reported(hw?.productDate)}</Value></SettingRow>
          <SettingRow label={t('cubeMonitor.features')} detail={<span className={MONO}>{features}</span>} wrapDetail />
        </SettingsGroup>
        <DeviceInfoGroup cube={cube} />
        <div data-ui="CubeMonitor.actions" className="flex min-h-8 flex-wrap gap-2">
          {cube.status !== 'idle' ? (
            <>
              <button type="button" className={sm('secondary')} disabled={busy || !connected || cube.reconnecting} onClick={run(requestBattery)}>
                {t('cubeMonitor.askBattery')}
              </button>
              <button type="button" className={sm('secondary')} disabled={busy || !connected || cube.reconnecting} onClick={run(markSolved)}>
                {t('smartCube.markSolved')}
              </button>
              <button type="button" className={sm('secondary')} onClick={disconnect}>{t('smartCube.disconnect')}</button>
            </>
          ) : (
            <>
              {canReconnect && (
                <button type="button" className={sm('primary')} onClick={() => void reconnect()}>{t('smartCube.reconnect')}</button>
              )}
              <button type="button" className={sm(canReconnect ? 'secondary' : 'primary')} onClick={() => openAppDialog('smartCube')}>
                {t('cubeMonitor.connect')}
              </button>
              <button type="button" className={sm('secondary')} onClick={() => void connectTestCube()}>{t('cubeMonitor.connectDevCube')}</button>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}

const deviceInfoText = (value: DeviceInfoValue | undefined) =>
  !value ? DASH : value.error ? `${DASH} (${value.error})` : value.text !== undefined ? `${value.text} (${value.hex})` : value.hex ?? DASH;

/** What the cube's Device Information service gave, and whether it holds the MAC in use. */
function DeviceInfoGroup({ cube }: { cube: SmartCubeSnapshot }) {
  const { t } = useT();
  const info = cube.deviceInfo;
  const guesses = macCandidatesFromDeviceInfo(info);
  const mac = cube.link?.mac;
  const holds = !info ? DASH : !mac
    ? t('cubeMonitor.deviceInfo.holdsMac.unknown', { count: guesses.length })
    : t(guesses.includes(mac) ? 'cubeMonitor.deviceInfo.holdsMac.yes' : 'cubeMonitor.deviceInfo.holdsMac.no', { count: guesses.length });
  return (
    <div data-ui="CubeMonitor.deviceInfo" className="space-y-1.5">
      <h3 className="px-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.deviceInfo')}</h3>
      <SettingsGroup>
        {!info ? (
          <SettingRow label={t('cubeMonitor.deviceInfo.service')} detail={t('cubeMonitor.deviceInfo.notRead')} wrapDetail />
        ) : info.service ? (
          <SettingRow label={t('cubeMonitor.deviceInfo.service')}><Value>{`${DASH} (${info.service})`}</Value></SettingRow>
        ) : (
          <>
            <SettingRow label={t('cubeMonitor.deviceInfo.holdsMac')} detail={holds} wrapDetail />
            {DEVICE_INFO_CHARACTERISTICS.map(({ key }) => (
              <SettingRow key={key} label={t(`cubeMonitor.deviceInfo.${key}`)}
                detail={<span className={`${MONO} break-all`}>{deviceInfoText(info.values[key])}</span>} wrapDetail />
            ))}
          </>
        )}
      </SettingsGroup>
    </div>
  );
}

function StatePanel({ cube }: { cube: SmartCubeSnapshot }) {
  const { t } = useT();
  const { holding } = useSmartCubeSettings();
  const state = cube.status === 'connected' ? cube.state : null;
  const frame = holdingFrame(holding);
  const guide = useMemo<CubeGuide | null>(() => (state ? { state, move: { frame, alg: '' } } : null), [state, frame]);
  const solved = state === null ? null : stateEquals(state, SOLVED);
  return (
    <Panel title={t('cubeMonitor.state')} icon={PULSE_ICON} className="min-w-0"
      aside={(
        <span data-ui="CubeMonitor.solved" className={`text-xs font-medium ${solved === null ? 'text-zinc-500 dark:text-zinc-400' : solved ? 'text-emerald-700 dark:text-emerald-300' : 'text-zinc-700 dark:text-zinc-300'}`}>
          {t(solved === null ? 'cubeMonitor.stateUnknown' : solved ? 'cubeMonitor.solved' : 'cubeMonitor.notSolved')}
        </span>
      )}>
      <div data-ui="CubeMonitor.cube" className="mx-auto aspect-square w-full max-w-60">
        {guide
          ? <VirtualCube practice={null} holding={null} guide={guide} className="h-full w-full" />
          : <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-zinc-300 text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">{DASH}</div>}
      </div>
    </Panel>
  );
}

function GyroPanel({ cube, live }: { cube: SmartCubeSnapshot; live: MonitorSnapshot }) {
  const { t } = useT();
  const gyro = cube.status === 'connected' ? live.gyro : null;
  const none = cube.hardware?.gyroSupported === false || cube.link?.protocol === 'qiyi' || cube.link?.protocol === 'giiker';
  const q = gyro?.quaternion;
  const v = gyro?.velocity;
  const value = (n: number | undefined) => (n === undefined ? DASH : signed(n));
  return (
    <Panel title={t('cubeMonitor.gyro')} icon={COMPASS_ICON} className="min-w-0"
      aside={<span className="text-xs text-zinc-500 dark:text-zinc-400">{cube.status !== 'connected' ? '' : none ? t('cubeMonitor.gyro.none') : gyro ? '' : t('cubeMonitor.gyro.waiting')}</span>}>
      <div data-ui="CubeMonitor.gyro" className="space-y-3">
        <Figures fill className="rounded-xl border border-zinc-200 bg-surface py-2.5 dark:border-zinc-800">
          {(['x', 'y', 'z', 'w'] as const).map((axis) => <Figure key={axis} size="sm" label={`q${axis}`} value={value(q?.[axis])} />)}
        </Figures>
        <Figures fill className="rounded-xl border border-zinc-200 bg-surface py-2.5 dark:border-zinc-800">
          {(['x', 'y', 'z'] as const).map((axis) => <Figure key={axis} size="sm" label={`v${axis}`} value={value(v?.[axis])} />)}
        </Figures>
        <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.gyro.quaternion')} · {t('cubeMonitor.gyro.velocity')}</p>
      </div>
    </Panel>
  );
}

interface TurnRow {
  turn: MonitorTurn;
  read: { move: string; slice: boolean };
  delay: number | null;
}

const TurnLine = memo(function TurnLine({ row, sliceLabel, recoveredLabel }: { row: TurnRow; sliceLabel: string; recoveredLabel: string }) {
  const { turn, read, delay } = row;
  return (
    <tr className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
      <td className="py-1 pl-3 pr-1.5 text-zinc-500 dark:text-zinc-400">{turn.serial}</td>
      <td className="px-1.5 py-1">{turn.reported}</td>
      <td className="px-1.5 py-1">
        <span className={read.slice ? 'font-semibold text-sky-700 dark:text-sky-300' : ''}>{read.move}</span>
        {read.slice && <span className="ml-1 font-sans text-[10px] text-sky-700 dark:text-sky-300">{sliceLabel}</span>}
      </td>
      <td className="px-1.5 py-1 text-right">{turn.cubeTime === null ? (turn.recovered ? <span className="font-sans text-[10px] text-zinc-500 dark:text-zinc-400">{recoveredLabel}</span> : DASH) : Math.round(turn.cubeTime)}</td>
      <td className="px-1.5 py-1 text-right">{shortClockTime(turn.hostTime)}</td>
      <td className="py-1 pl-1.5 pr-3 text-right">{delay === null ? DASH : Math.round(delay)}</td>
    </tr>
  );
});

function TurnsPanel({ cube, live }: { cube: SmartCubeSnapshot; live: MonitorSnapshot }) {
  const { t } = useT();
  const { holding } = useSmartCubeSettings();
  const rows = useMemo(() => {
    const read = readEachTurn(live.turns.map((turn) => ({ face: turn.face, amount: turn.amount, t: turn.cubeTime ?? turn.hostTime })), holdingFrame(holding));
    const delays = monitor.turnDelays(live.turns);
    return live.turns.map((turn, i): TurnRow => ({ turn, read: read[i], delay: delays[i] })).reverse();
  }, [live.turns, holding]);
  const noClock = cube.link !== null && !cube.link.capabilities.cubeClock;
  const head = 'sticky top-0 whitespace-nowrap bg-surface px-1.5 py-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400';
  return (
    <Panel title={t('cubeMonitor.turns')} icon={LIST_ICON} className="min-w-0">
      <div data-ui="CubeMonitor.turns" className="space-y-2">
        <div className={SCROLL_BOX}>
          <table className={`w-full text-xs ${MONO}`}>
            <thead>
              <tr className="text-left">
                <th className={`${head} pl-3`}>#</th>
                <th className={head}>{t('cubeMonitor.turns.reported')}</th>
                <th className={head}>{t('cubeMonitor.turns.read')}</th>
                <th className={`${head} text-right`}>{t('cubeMonitor.turns.cubeTime')}</th>
                <th className={`${head} text-right`}>{t('cubeMonitor.turns.received')}</th>
                <th className={`${head} pr-3 text-right`}>{t('cubeMonitor.turns.delay')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <TurnLine key={row.turn.seq} row={row} sliceLabel={t('cubeMonitor.turns.slice')} recoveredLabel={t('cubeMonitor.turns.recovered')} />
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="px-3 py-6 text-center font-sans text-sm text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.turns.empty')}</p>}
        </div>
        <p className="min-h-4 px-1 text-xs text-amber-700 dark:text-amber-300">{noClock ? t('cubeMonitor.turns.noClock') : ''}</p>
        <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.turns.note', { limit: monitor.TURN_LIMIT })}</p>
      </div>
    </Panel>
  );
}

const PacketLine = memo(function PacketLine({ packet, invalidLabel }: { packet: MonitorPacket; invalidLabel: string }) {
  const plain = packet.plain && packet.plain !== packet.data ? packet.plain : '';
  const tone = packet.op === 'notify' ? 'text-zinc-500 dark:text-zinc-400' : 'text-violet-700 dark:text-violet-300';
  return (
    <li className="border-b border-zinc-100 px-3 py-1.5 last:border-0 dark:border-zinc-800/60">
      <div className="flex gap-2 text-[11px]">
        <span className="text-zinc-500 dark:text-zinc-400">{clockTime(packet.t)}</span>
        <span className={`w-12 ${tone}`}>{packet.op}</span>
        <span className="text-zinc-500 dark:text-zinc-400">{shortUuid(packet.characteristic)}</span>
        {packet.valid === false && <span className="font-sans text-rose-700 dark:text-rose-300">{invalidLabel}</span>}
        {packet.error && <span className="min-w-0 truncate font-sans text-rose-700 dark:text-rose-300">{packet.error}</span>}
      </div>
      <p className="break-all text-xs text-zinc-900 dark:text-zinc-100">{bytes(packet.data)}</p>
      {plain && <p className="break-all text-xs text-emerald-800 dark:text-emerald-300">{bytes(plain)}</p>}
    </li>
  );
});

/** The log as text, for pasting into an issue or a note. */
function logText(cube: SmartCubeSnapshot, live: MonitorSnapshot, rows: { turn: MonitorTurn; move: string; delay: number | null }[]): string {
  const link = cube.link;
  const lines = [
    `CFOP Trainer cube monitor, ${new Date().toISOString()}`,
    `status: ${cube.status}${cube.reconnecting ? ' (reconnecting)' : ''}${cube.problem ? ` (${cube.problem})` : ''}${cube.virtual ? ' (developer cube)' : ''}`,
    `name: ${cube.deviceName ?? ''}`,
    `brand: ${link?.brand ?? ''}  protocol: ${link?.protocol ?? ''}  mac: ${link?.mac ?? ''}`,
    `model: ${cube.model ?? ''}  firmware: ${cube.firmware ?? ''}  hardware: ${cube.hardware?.hardwareVersion ?? ''}  made: ${cube.hardware?.productDate ?? ''}`,
    `capabilities: ${link ? JSON.stringify(link.capabilities) : ''}  gyro: ${cube.hardware?.gyroSupported ?? ''}`,
    `battery: ${cube.battery ?? ''}`,
    `device information: ${!cube.deviceInfo ? 'not read' : cube.deviceInfo.service ? cube.deviceInfo.service
      : DEVICE_INFO_CHARACTERISTICS.map(({ key }) => `${key}=${deviceInfoText(cube.deviceInfo?.values[key])}`).join('  ')}`,
    '',
    `turns (newest first): serial reported read cubeTime received delayMs`,
    ...rows.map(({ turn, move, delay }) =>
      `${turn.serial} ${turn.reported} ${move} ${turn.cubeTime === null ? '-' : Math.round(turn.cubeTime)} ${clockTime(turn.hostTime)} ${delay === null ? '-' : Math.round(delay)}${turn.recovered ? ' history' : ''}`),
    '',
    `packets (newest first, ${live.packets.length} of ${live.packetCount}): time op characteristic valid air [plain]`,
    ...live.packets.slice().reverse().map((p) =>
      `${clockTime(p.t)} ${p.op} ${p.characteristic ?? '-'} ${p.valid === undefined ? '-' : p.valid} ${p.data}${p.plain && p.plain !== p.data ? ` ${p.plain}` : ''}${p.error ? ` error: ${p.error}` : ''}`),
  ];
  return lines.join('\n');
}

function PacketsPanel({ cube, live }: { cube: SmartCubeSnapshot; live: MonitorSnapshot }) {
  const { t } = useT();
  const { holding } = useSmartCubeSettings();
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const packets = useMemo(() => live.packets.slice().reverse(), [live.packets]);
  const virtual = cube.virtual;
  const copy = async () => {
    const read = readEachTurn(live.turns.map((turn) => ({ face: turn.face, amount: turn.amount, t: turn.cubeTime ?? turn.hostTime })), holdingFrame(holding));
    const delays = monitor.turnDelays(live.turns);
    const rows = live.turns.map((turn, i) => ({ turn, move: read[i].move, delay: delays[i] })).reverse();
    try {
      await navigator.clipboard.writeText(logText(cube, live, rows));
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
  };
  const sm = buttonClass('secondary', 'sm');
  const status = virtual ? '\u00a0' : copied === 'ok' ? t('cubeMonitor.packets.copied')
    : copied === 'failed' ? t('cubeMonitor.packets.copyFailed')
      : live.paused ? t('cubeMonitor.packets.skipped', { count: live.skipped })
        : t('cubeMonitor.packets.kept', { kept: live.packets.length, total: live.packetCount });
  return (
    <Panel title={t('cubeMonitor.packets')} icon={BYTES_ICON} className="min-w-0"
      action={(
        <span className="flex gap-1.5">
          <button type="button" data-ui="CubeMonitor.pause" className={sm} onClick={() => monitor.setCubeMonitorPaused(!live.paused)}>
            {t(live.paused ? 'cubeMonitor.packets.resume' : 'cubeMonitor.packets.pause')}
          </button>
          <button type="button" data-ui="CubeMonitor.copy" className={sm} onClick={() => void copy()} onBlur={() => setCopied(null)}>{t('cubeMonitor.packets.copy')}</button>
          <button type="button" className={sm} onClick={() => { setCopied(null); monitor.clearCubeMonitor(); }}>{t('cubeMonitor.packets.clear')}</button>
        </span>
      )}>
      <div data-ui="CubeMonitor.packets" className="space-y-2">
        <p role="status" className={`truncate px-1 text-xs ${MONO} ${copied === 'failed' ? 'text-rose-700 dark:text-rose-300' : live.paused ? 'text-amber-700 dark:text-amber-300' : 'text-zinc-500 dark:text-zinc-400'}`}>
          {status}
        </p>
        <div className={SCROLL_BOX}>
          {virtual
            ? <p className="px-3 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.packets.virtual')}</p>
            : packets.length === 0
              ? <p className="px-3 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.packets.empty')}</p>
              : (
                <ul className={MONO}>
                  {packets.map((packet) => <PacketLine key={packet.seq} packet={packet} invalidLabel={t('cubeMonitor.packets.invalid')} />)}
                </ul>
              )}
        </div>
        <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">{t('cubeMonitor.packets.note', { limit: monitor.PACKET_LIMIT })}</p>
      </div>
    </Panel>
  );
}

export function CubeMonitor() {
  const { t } = useT();
  const router = useRouter();
  const { known, active } = useDevMode();
  const cube = useSmartCube();
  const live = useSyncExternalStore(monitor.subscribe, monitor.getSnapshot, monitor.getServerSnapshot);
  const now = useNow();
  useEffect(() => {
    if (known && !active) router.replace('/');
  }, [known, active, router]);
  // DevMode starts it with the mode; this covers a page opened before that has run.
  useEffect(() => { if (active) monitor.startCubeMonitor(); }, [active]);
  if (!active) return null;
  return (
    <div data-ui="CubeMonitor" className="mx-auto w-full max-w-5xl space-y-4">
      <p className="px-1 text-sm text-zinc-600 dark:text-zinc-300">{t('cubeMonitor.intro')}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <ConnectionPanel cube={cube} live={live} now={now} />
        <div className="grid content-start gap-4">
          <StatePanel cube={cube} />
          <GyroPanel cube={cube} live={live} />
        </div>
        <TurnsPanel cube={cube} live={live} />
        <PacketsPanel cube={cube} live={live} />
      </div>
    </div>
  );
}
