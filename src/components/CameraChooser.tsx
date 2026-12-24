'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { setCameraSettings, type CameraSettings } from '@/lib/camera/camera-settings-store';
import type { CameraSource } from '@/lib/camera/camera-source';
import { chosenOption, facingOf, type CameraKind, type CameraOption } from '@/lib/camera/camera-view';
import { AppModal } from './AppModal';
import { buttonClass, Icon, Loader, Segmented } from './ui';

// The cameras of the phone to choose from (docs/camera-solve.md, "The
// cameras"): opened by a tap on the picture on the scramble screen, or from
// the settings under it. The picture is the camera's own, so what is chosen
// is seen at once.

const NAMES: Record<CameraKind, string> = {
  'front-wide': '前面 標準', 'front-ultra-wide': '前面 広角', 'back-wide': '背面 標準', 'back-ultra-wide': '背面 広角', 'back-telephoto': '背面 望遠',
};
const SIDES = { front: '前面', back: '背面' };
/** Farther than an arm and a table reach it makes no difference, and has not been tried. */
const FAR = 200;
const reachText = (cm: number) => (cm < 100 ? `約 ${cm} cm まで` : cm < FAR ? `約 ${(cm / 100).toFixed(1)} m まで` : '2 m 以上');

/** The option in use as the settings have it, and its words; the web view's camera is only a side. */
export function cameraChosen(settings: CameraSettings, native: boolean, options: readonly CameraOption[]) {
  if (!native || settings.way === 'page') return { kind: `${settings.facing}-wide` as const, name: SIDES[settings.facing], reach: null };
  const option = chosenOption(options, settings.camera, settings), kind = option?.kind ?? settings.camera;
  return { kind, name: kind ? NAMES[kind] : SIDES[settings.facing], reach: option && reachText(option.reach) };
}

/** What the camera sees, as in a mirror when it faces the solver: for the eye only, the frames read are not turned. */
export function CameraPicture({ source, ready, busy, className }: { source: CameraSource | null; ready: boolean; busy: boolean; className: string }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const at = place.current;
    if (!source || !at) return;
    const { preview } = source;
    at.append(preview);
    if (preview instanceof HTMLVideoElement) void preview.play().catch(() => {});
    return () => preview.remove();
  }, [source]);
  return (
    <div className={`relative ${className}`}>
      <div ref={place} aria-hidden="true" className={`flex h-full items-center justify-center transition-opacity *:max-h-full *:max-w-full *:rounded-xl *:object-contain *:ring-3 ${busy ? 'opacity-0' : ''} ${source?.facing === 'front' ? '*:-scale-x-100' : ''} ${ready ? '*:ring-emerald-500' : '*:ring-transparent'}`} />
      {busy && <span className="absolute inset-0 flex items-center justify-center"><Loader className="size-6 text-[#43bd89]" /></span>}
    </div>
  );
}

const SWITCH_ICON = (
  <Icon className="size-4">
    <path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" /><path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5" /><circle cx="12" cy="12" r="3" /><path d="m18 22-3-3 3-3" /><path d="m6 2 3 3-3 3" />
  </Icon>
);

/** Over the picture on the scramble screen: framed, with a mark of its own, so that it looks like what it is. */
export function ChooseCameraButton({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <button type="button" data-ui="CameraSolve.choose" aria-haspopup="dialog" aria-label={`カメラを選ぶ。今は${name}`} onClick={onPress}
      className="absolute inset-0 rounded-xl ring-1 ring-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:ring-zinc-600">
      <span className="absolute -right-1.5 -bottom-1.5 inline-flex size-7 items-center justify-center rounded-full border border-zinc-300 bg-white text-zinc-700 shadow-sm dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100">{SWITCH_ICON}</span>
    </button>
  );
}

export function CameraChooser({ settings, native, options, source, ready, problem, status, onRetry, onClose }: {
  settings: CameraSettings;
  native: boolean;
  options: readonly CameraOption[];
  source: CameraSource | null;
  ready: boolean;
  problem: string | null;
  /** How the cube is seen now, in the scramble screen's words. */
  status: ReactNode;
  onRetry: () => void;
  onClose: () => void;
}) {
  const byApp = native && settings.way === 'native', { kind } = cameraChosen(settings, native, options);
  const rows = byApp ? options.map((option) => ({ value: option.kind, name: NAMES[option.kind], reach: reachText(option.reach) }))
    : (['front', 'back'] as const).map((side) => ({ value: `${side}-wide` as const, name: SIDES[side], reach: null }));
  return (
    <AppModal title="カメラを選ぶ" onClose={onClose}>
      <div data-ui="CameraChooser" className="space-y-3">
        {/* Of one height whatever the picture's shape, so that nothing moves when another camera is chosen: what the rows leave of the dialog (AppModal). */}
        <div style={{ height: `clamp(8rem, 92dvh - 1rem - env(safe-area-inset-bottom) - ${13.5 + rows.length * 2.875}rem, 22rem)` }} className="relative rounded-xl bg-surface-inset p-2">
          <CameraPicture source={problem ? null : source} ready={ready} busy={!source && !problem} className="h-full" />
          {problem && (
            <div className="absolute inset-0 flex items-center justify-center">
              <button type="button" onClick={onRetry} className={buttonClass('secondary', 'sm')}>もう一度試す</button>
            </div>
          )}
        </div>
        <div aria-live="polite" className="flex h-10 items-center justify-center text-center text-sm leading-5 text-zinc-600 dark:text-zinc-300"><p>{status}</p></div>
        <Segmented label="カメラ" vertical value={kind} className="*:h-11"
          onChange={(chosen) => setCameraSettings(byApp ? { camera: chosen, facing: facingOf(chosen) } : { facing: facingOf(chosen) })}
          options={rows.map(({ value, name, reach }) => ({
            value, name: reach ? `${name}、${reach}` : name,
            label: <span className="flex w-full items-baseline justify-between gap-3"><span>{name}</span>{reach && <span className="text-xs font-normal tabular-nums">{reach}</span>}</span>,
          }))} />
        {byApp && <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">距離はキューブを読めるおよその遠さです。明るさによって変わります。</p>}
      </div>
    </AppModal>
  );
}
