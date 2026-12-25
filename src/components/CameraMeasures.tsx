'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import type { OpenedCamera } from '@/lib/camera/camera-source';
import { focalOf, seenAlong, widestOf, type CameraLens, type PhoneCamera } from '@/lib/camera/camera-view';
import { getCameraRuns, getServerCameraRuns, subscribeCameraRuns, type CameraRun } from '@/lib/camera/camera-runs';
import type { ThermalState } from '@/lib/camera/native-camera';
import type { Spread } from '@/lib/video-reader/live-measures';
import { CARD } from './ui';

// What reading a solve in front of the camera cost, as one table for one
// screenshot (docs/camera-solve.md, "The measurements"): the last solve's
// numbers, then a line for each solve since the app was opened, to see
// whether the phone tires.

/** The lines shown: the last ones. */
const LINES = 8;

const THERMAL: Record<ThermalState, string> = { nominal: '平常', fair: 'やや熱い', serious: '熱い', critical: '限界' };
const CLOCK = { taken: '撮影', stream: '再生', arrival: '受け取り' } as const;
const LENS: Record<CameraLens, string> = { wide: '広角', 'ultra-wide': '超広角', telephoto: '望遠', outer: '外側の超広角', inner: '内側の超広角', other: 'そのほか' };
const STRAIGHT: Record<OpenedCamera['straightened'], string> = { yes: 'あり', no: 'なし', none: '対応なし' };
export const degreesText = ({ across, down }: { across: number; down: number }) => `${across.toFixed(0)}° x ${down.toFixed(0)}°`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`;
const spread = ({ median, most }: Spread) => `${median.toFixed(1)} / ${most.toFixed(1)}`;
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

export function CameraMeasures() {
  const runs = useSyncExternalStore(subscribeCameraRuns, getCameraRuns, getServerCameraRuns);
  const last = runs[runs.length - 1];
  if (!last) return null;
  const { measures: m } = last;
  const rest = m.after.all - m.after.frames - (last.search ?? 0);
  return (
    <section data-ui="CameraMeasures" aria-label="測定" className={`${CARD} w-full p-4`}>
      <h2 className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">測定 ・ {last.number} 本目</h2>
      <div className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <Rows title="カメラ" rows={[
          ['取り込み', `${m.way === 'native' ? 'アプリ' : 'ウェブ'} ・ ${m.facing === 'front' ? '前面' : '背面'}`],
          ['コマの大きさ', `${m.width} x ${m.height}`],
          ['1 秒のコマ', `${m.camera.perSecond.toFixed(1)} / 15`],
          ['最も空いた間', `${m.camera.longestGap.toFixed(0)} ms`],
          ['抜けたコマ', `${m.camera.missed} / ${m.camera.frames + m.camera.missed}`],
          ['コマの時刻', CLOCK[m.clock]],
          ['左右反転', last.mirrored === null ? '確かめられず' : last.mirrored ? 'あり (直した)' : 'なし'],
        ]} />
        <Rows title="画角 (横 x 縦)" rows={[
          ['名前', <span key="name" className="font-sans">{m.opened?.name ?? '-'}</span>],
          ['レンズ', m.opened ? LENS[m.opened.lens] : '-'],
          ['形式', m.opened ? `${m.opened.format.width} x ${m.opened.format.height}${m.opened.shape ? ` ・ ${m.opened.shape}` : ''}` : '-'],
          ['画角', m.opened?.seen ? degreesText(m.opened.seen) : '-'],
          ['ゆがみ補正', m.opened ? STRAIGHT[m.opened.straightened] : '-'],
          ['キューブ (中央値 / 最小)', m.size ? `${m.size.median.toFixed(0)} / ${m.size.least.toFixed(0)} px` : '-'],
        ]} />
        <Rows title="1 コマの読み取り (ms、中央値 / 95%)" rows={[
          ['面を探す', spread(m.reading.faces)],
          ['向き', spread(m.reading.poses)],
          ['色', spread(m.reading.colours)],
          ['追う', spread(m.reading.track)],
          ['合計', spread(m.reading.all)],
          ['届いてから', spread(m.late)],
          ['後で読んだコマ', `${m.left + (m.between?.held ?? 0)}${m.held.bytes ? ` (${megabytes(m.held.bytes)})` : ''}`],
          ...(m.between ? [['30 にして増えた / 失ったコマ', `${m.between.held} / ${m.between.lost}`] as const] : []),
        ]} />
        <Rows title="スクランブルの案内" rows={[
          ['そろったキューブを見つけるまで', m.scrambling.foundAfter === null ? '-' : seconds(m.scrambling.foundAfter)],
          ['見えた手', `${m.scrambling.turns}`],
          ['手の遅れ (ms)', m.scrambling.late ? spread(m.scrambling.late) : '-'],
          ['見失った', m.scrambling.lost ? `${m.scrambling.lost} 回 ・ ${seconds(m.scrambling.lostFor)}` : 'なし'],
          ['1 秒のコマ', m.scrambling.perSecond.toFixed(1)],
        ]} />
        <Rows title="止めたあと" rows={[
          ['残りのコマ', seconds(m.after.frames)],
          ['手順の探索', last.search === null ? '-' : `${seconds(last.search)}${last.searches > 1 ? ` (${last.searches} 回)` : ''}`],
          ['ほか', last.search === null ? '-' : seconds(rest)],
          ['結果まで', seconds(m.after.all)],
          ['色の当てはまり', last.fit === null ? '-' : last.fit.toFixed(3)],
          ['スクランブル', last.asShown === null ? '-' : last.asShown ? '画面と同じ' : '画面と違う'],
        ]} />
      </div>
      {last.wide && <div className="mt-4"><Rows title="候補の数による違い (時間 ・ メモリ ・ 点)" rows={wideRows(last.wide)} /></div>}
      {m.opened && m.opened.cameras.length > 0 && <Cameras opened={m.opened} upright={m.width < m.height} />}
      <table translate="no" className="mt-4 w-full border-t border-zinc-200 text-right text-[11px] tabular-nums dark:border-zinc-800">
        <thead className="text-zinc-500 dark:text-zinc-400">
          <tr className="*:pt-3 *:font-normal"><th scope="col" className="text-left">本</th><th scope="col">時間</th><th scope="col">手順</th><th scope="col">1 コマ</th><th scope="col">コマ/秒</th><th scope="col">結果まで</th><th scope="col">電池</th><th scope="col">熱</th></tr>
        </thead>
        <tbody className="font-mono text-zinc-700 dark:text-zinc-200">
          {runs.slice(-LINES).map((run) => (
            <tr key={run.number} className="*:pt-1">
              <td className="text-left">{run.number}</td>
              <td>{(run.ms / 1000).toFixed(2)}</td>
              <td className="font-sans">{run.read ? '読めた' : 'x'}</td>
              <td>{run.measures.reading.all.median.toFixed(0)}/{run.measures.reading.all.most.toFixed(0)}</td>
              <td>{run.measures.camera.perSecond.toFixed(1)}</td>
              <td>{(run.measures.after.all / 1000).toFixed(1)}</td>
              <td>{run.battery === null ? '-' : `${Math.round(run.battery * 100)}%`}</td>
              <td className="font-sans">{run.thermal ? THERMAL[run.thermal] : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** One search with each number of states: its time, the memory it took (what the device lost, else what its tables come to), and its score, to be compared. */
function wideRows({ asked, done }: NonNullable<CameraRun['wide']>) {
  const rows = done.map(({ states, measure }) => [
    `候補 ${states.toLocaleString('en')}`, measure ? `${seconds(measure.ms)} ・ ${megabytes(measure.memory ?? measure.bytes)} ・ ${measure.score?.toFixed(1) ?? 'x'}` : 'できませんでした',
  ] as const);
  return done.length < asked ? [...rows, ['測っています', ''] as const] : rows;
}

/** Every camera of the phone with the widest it could give, held as the solve was. */
function Cameras({ opened, upright }: { opened: OpenedCamera; upright: boolean }) {
  const seen = (camera: PhoneCamera) => {
    const widest = widestOf([camera]);
    if (!widest) return '-';
    const focal = focalOf(widest.width, widest.fov);
    const [long, short] = [widest.width, widest.height].sort((a, b) => b - a).map((side) => seenAlong(side, focal));
    return `${degreesText(upright ? { across: short, down: long } : { across: long, down: short })} ・ ${Math.max(widest.width, widest.height)} px`;
  };
  return (
    <div className="mt-4">
      <Rows title="この iPhone のカメラと最も広い画角 (横 x 縦)" rows={opened.cameras.map((camera) => [
        `${camera.facing === 'front' ? '前面' : '背面'} ・ ${LENS[camera.lens]}${camera.joined ? ' (自動切り替え)' : ''}${camera.id === opened.id ? ' ・ 使用中' : ''}`, seen(camera),
      ] as const)} />
    </div>
  );
}

function Rows({ title, rows }: { title: string; rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <div>
      <h3 className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">{title}</h3>
      <dl translate="no" className="mt-1 space-y-0.5 text-[11px] tabular-nums">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-2">
            <dt className="text-zinc-500 dark:text-zinc-400">{name}</dt>
            <dd className="text-right font-mono text-zinc-700 dark:text-zinc-200">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
