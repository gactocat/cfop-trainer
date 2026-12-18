'use client';

import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { TitleBar } from '@/components/AppModal';
import { BatteryLevel } from '@/components/BatteryLevel';
import { BOOK_ICON } from '@/components/PageIntro';
import {
  buttonClass, ChevronIcon, CopyText, Icon, INPUT, Loader, MarkChip, Segmented, SettingRow, SettingsGroup,
} from '@/components/ui';

// Mockups for the smart cube connection study. ?v= picks the screen,
// ?os= (windows, android, mac) the guide's first tab.

type Os = 'windows' | 'android' | 'mac';
const sm = (variant: Parameters<typeof buttonClass>[0]) => buttonClass(variant, 'sm');
const NAME = 'GANi4_B5F0';
const CHECK = <Icon className="size-3.5"><path d="M20 6 9 17l-5-5" /></Icon>;

/** The dialog as AppModal draws it, in the page instead of the top layer. */
function Dialog({ children, title = 'スマートキューブ' }: { children: ReactNode; title?: string }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40">
      <div data-ui="AppModal" className="mx-auto mt-[max(1rem,8dvh)] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 shadow-xl dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
        <TitleBar title={title} onClose={() => {}} />
        <div className="space-y-3 p-4 text-sm">{children}</div>
      </div>
    </div>
  );
}

/** A folded band in the drills' guide look ("How to use"), here started open or folded. */
function Band({ title, summary, open: initial = false, children }: { title: string; summary: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="w-full rounded-2xl border border-zinc-200 bg-surface-inset text-left dark:border-zinc-800">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left sm:px-4">
        <span className="min-w-0 flex-1 text-sm leading-5">
          <span className="mr-2 inline-flex items-center gap-1.5 align-top font-semibold text-zinc-700 dark:text-zinc-300">
            <span className="text-zinc-500 dark:text-zinc-400">{BOOK_ICON}</span>{title}
          </span>
          {!open && <span className="text-zinc-600 dark:text-zinc-400">{summary}</span>}
        </span>
        <ChevronIcon className={`size-4 shrink-0 text-zinc-500 dark:text-zinc-400 ${open ? '-rotate-90' : 'rotate-90'}`} />
      </button>
      {open && <div className="space-y-3 px-3 pb-3 text-sm leading-6 text-zinc-700 sm:px-4 sm:pb-4 dark:text-zinc-300">{children}</div>}
    </div>
  );
}

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-2">
          <span className="w-4 shrink-0 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}.</span>
          <div className="min-w-0 flex-1 space-y-1">{step}</div>
        </li>
      ))}
    </ol>
  );
}

/** The cube row at the top: its name, what it is doing and one quiet action. */
function CubeRow({ detail, amber = false, action }: { detail: ReactNode; amber?: boolean; action?: ReactNode }) {
  return (
    <SettingRow label={NAME} detail={<span className={amber ? 'text-amber-800 dark:text-amber-200' : ''}>{detail}</span>}>
      {action}
    </SettingRow>
  );
}

/** The MAC field with the name's last two bytes already in it: four bytes to type. */
function MacField({ value, note }: { value: string; note: 'empty' | 'match' | 'mismatch' }) {
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <label className={`${INPUT} flex items-center gap-0 font-mono focus-within:ring-2 focus-within:ring-emerald-500`}>
          <input defaultValue={value} placeholder="AB:12:CD:34" spellCheck={false} className="w-0 min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-600" />
          <span className="text-zinc-500 dark:text-zinc-400">:B5:F0</span>
        </label>
        <button type="button" className={buttonClass('primary')}>接続</button>
      </div>
      <p className={`flex h-4 items-center gap-1 text-xs ${note === 'match' ? 'text-emerald-700 dark:text-emerald-300' : note === 'mismatch' ? 'text-amber-800 dark:text-amber-200' : 'text-zinc-500 dark:text-zinc-400'}`}>
        {note === 'match' && CHECK}
        {note === 'empty' ? 'B5:F0 は名前から入れてあります' : note === 'match' ? '形も末尾も合っています' : '末尾が名前 (B5F0) と合いません'}
      </p>
    </div>
  );
}

/** Where to find the MAC, by this computer or phone. */
function FindGuide({ os, open }: { os: Os; open: boolean }) {
  const [way, setWay] = useState<'scan' | 'flag' | 'app'>(os === 'mac' ? 'flag' : 'scan');
  const scanName = os === 'android' ? 'スマホで探す' : os === 'mac' ? 'Mac で探す' : 'PC で探す';
  return (
    <Band title="MAC アドレスの見つけ方" summary={os === 'mac' ? 'Chrome の設定で読ませる' : 'Chrome で 1 分'} open={open}>
      <Segmented label="見つけ方" value={way} onChange={setWay} options={[
        { value: 'scan', label: scanName },
        { value: 'flag', label: '自動で読む' },
        { value: 'app', label: 'iOS アプリ' },
      ]} />
      {way === 'scan' && (
        <Steps steps={[
          <><p>この URL を新しいタブで開く</p><CopyText text="chrome://bluetooth-internals/#devices" /></>,
          <p key="2">「Start scan」を押して、キューブを回して起こす</p>,
          <p key="3">名前が <span translate="no" className="font-mono">{NAME}</span> の行の Address をコピーして、ここに貼る</p>,
        ]} />
      )}
      {way === 'flag' && (
        <Steps steps={[
          <><p>この URL を開く</p><CopyText text="chrome://flags/#enable-experimental-web-platform-features" /></>,
          <p key="2">光っている項目を Enabled にする</p>,
          <p key="3">Chrome を再起動して、もう一度つなぐ</p>,
        ]} />
      )}
      {way === 'app' && <p>iPhone の CFOP Trainer アプリでこのキューブをつなぐと、スマートキューブの画面に MAC アドレスがコピーのボタンつきで出ます。</p>}
      {way === 'scan' && os === 'android' && <p className="text-xs text-zinc-500 dark:text-zinc-400">開けないときは、nRF Connect などの Bluetooth のアプリでも名前の横に出ます。</p>}
      {way === 'scan' && os === 'mac' && <p className="text-xs text-zinc-500 dark:text-zinc-400">Mac ではこの画面の Address は本物ではありません。「自動で読む」を使ってください。</p>}
    </Band>
  );
}

// The dialog today when the MAC is asked for (SmartCubePanel, needs-mac).
function Now() {
  const [way, setWay] = useState<'auto' | 'app' | null>(null);
  return (
    <Dialog>
      <SettingsGroup>
        <CubeRow detail="接続するには MAC アドレスを入力してください。" action={<button type="button" className={sm('primary')}>キューブを接続</button>} />
        <SettingRow label="キューブの状態"><span className="flex items-center gap-3"><span className="text-zinc-600 dark:text-zinc-300">-</span><button type="button" disabled className={sm('secondary')}>そろった状態にする</button></span></SettingRow>
      </SettingsGroup>
      <SettingsGroup>
        <SettingRow label="MAC アドレス" stacked>
          <div className="space-y-2">
            <div className="flex gap-2">
              <input placeholder="AB:12:CD:34:EF:56" className={`${INPUT} font-mono`} />
              <button type="button" className={buttonClass('primary')}>接続</button>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">MAC アドレスの調べ方</p>
            <Segmented label="調べ方" value={way} onChange={setWay} options={[{ value: 'auto', label: '自動で読む' }, { value: 'app', label: 'iOS アプリ' }]} />
          </div>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup><SettingRow label="記録したソルブ" detail="0 件" /></SettingsGroup>
    </Dialog>
  );
}

// A: the MAC as one step of its own, opened by itself, with the way to find it
// for this computer or phone folded under it.
function ProposalA({ os, guide }: { os: Os; guide: boolean }) {
  return (
    <Dialog>
      <SettingsGroup>
        <CubeRow detail="最初の 1 回だけ、MAC アドレスが要ります" action={<button type="button" className={sm('secondary')}>別のキューブ</button>} />
        <SettingRow label="MAC アドレス" stacked>
          <MacField value={guide ? 'D4:7A:12:9C' : ''} note={guide ? 'match' : 'empty'} />
        </SettingRow>
      </SettingsGroup>
      <FindGuide os={os} open={guide} />
    </Dialog>
  );
}

// B: the browser reads it: the flag first, typed in only when asked for.
function ProposalB({ resume }: { resume: boolean }) {
  if (resume) {
    return (
      <Dialog>
        <SettingsGroup>
          <SettingRow label="自動で読む準備ができました" detail={<span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300">{CHECK}Chrome がキューブの MAC を読めます</span>} />
          <div className="flex flex-col items-center gap-3 px-4 py-5">
            <p className="text-center text-zinc-600 dark:text-zinc-300">キューブを回して起こしてから、つないでください。</p>
            <button type="button" className={buttonClass('primary', 'lg')}>{NAME} をつなぐ</button>
          </div>
        </SettingsGroup>
      </Dialog>
    );
  }
  return (
    <Dialog>
      <SettingsGroup>
        <CubeRow detail="GAN は最初に MAC アドレスが要ります" />
        <div className="space-y-3 px-4 py-4">
          <p className="font-medium">Chrome に自動で読ませる (1 回だけ、1 分)</p>
          <Steps steps={[
            <><p>この URL を新しいタブで開く</p><CopyText text="chrome://flags/#enable-experimental-web-platform-features" /></>,
            <p key="2">光っている項目を Enabled にする</p>,
            <p key="3">flags の画面の下に出る「Relaunch」で Chrome を開き直す。このページに戻ります</p>,
          ]} />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">実験的な機能の切り替えです。いつでも Default に戻せます。</p>
        </div>
      </SettingsGroup>
      <div className="flex justify-center">
        <button type="button" className={sm('secondary')}>MAC アドレスを手で入力する</button>
      </div>
    </Dialog>
  );
}

const BRANDS: { name: string; models: string; mac: boolean }[] = [
  { name: 'GAN', models: 'i4, 12 ui, 356 i3 …', mac: true },
  { name: 'MoYu', models: 'AI 2023, WeiLong V10 AI', mac: false },
  { name: 'QiYi', models: 'AI Smart Cube, Tornado V4 AI', mac: false },
  { name: 'Giiker / Xiaomi', models: 'i3s, Mi Smart', mac: false },
  { name: 'GoCube', models: 'GoCube, Edge, Connected', mac: false },
];

/** Where the wizard is: three dots and the step's name. */
function Stepper({ at }: { at: 1 | 2 | 3 }) {
  const names = ['キューブ', 'MAC', '確かめる'];
  return (
    <ol className="flex items-center justify-center gap-2 text-xs">
      {names.map((name, i) => (
        <li key={name} className={`flex items-center gap-1.5 ${i + 1 === at ? 'font-medium text-zinc-900 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400'}`}>
          <span className={`flex size-5 items-center justify-center rounded-full border text-[11px] ${i + 1 < at ? 'border-emerald-600 bg-emerald-600 text-white' : i + 1 === at ? 'border-zinc-900 dark:border-zinc-100' : 'border-zinc-300 dark:border-zinc-700'}`}>
            {i + 1 < at ? CHECK : i + 1}
          </span>
          {name}
          {i < names.length - 1 && <span className="ml-0.5 h-px w-5 bg-zinc-300 dark:bg-zinc-700" />}
        </li>
      ))}
    </ol>
  );
}

// C: a short wizard before the browser's chooser: the brand (so a GAN cube's
// MAC is found first), then the cube is proved by turning it.
function ProposalC({ connected }: { connected: boolean }) {
  if (connected) {
    return (
      <Dialog>
        <Stepper at={3} />
        <SettingsGroup>
          <SettingRow label={`${NAME} (GANi4)`} detail={<span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300">{CHECK}つながりました</span>}>
            <span className="text-sm"><BatteryLevel level={80} labelled /></span>
          </SettingRow>
          <div className="flex flex-col items-center gap-2 px-4 py-5">
            <p className="text-zinc-600 dark:text-zinc-300">どこか 1 面を回してみてください</p>
            <p translate="no" className="font-mono text-2xl tracking-wide">R U R&apos;</p>
            <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">{CHECK}回したとおりに届いています</p>
          </div>
        </SettingsGroup>
        <div className="flex justify-center"><button type="button" className={buttonClass('primary')}>はじめる</button></div>
      </Dialog>
    );
  }
  return (
    <Dialog>
      <Stepper at={1} />
      <p className="text-center text-zinc-600 dark:text-zinc-300">どのキューブをつなぎますか</p>
      <div className="grid gap-2">
        {BRANDS.map((brand) => (
          <button key={brand.name} type="button" className="press-shrink flex min-h-12 items-center gap-3 rounded-xl border border-zinc-200 bg-surface px-4 py-2 text-left dark:border-zinc-800">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{brand.name}</span>
              <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{brand.models}</span>
            </span>
            {brand.mac && <MarkChip>MAC が 1 回要る</MarkChip>}
            <ChevronIcon className="size-4 shrink-0 text-zinc-400" />
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** The solve screen's connect chip, as the page behind shows it. */
function Behind({ chip }: { chip: string }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-1">
        <span className={`${buttonClass('secondary', 'sm')} gap-1.5`}>{chip}</span>
      </div>
    </div>
  );
}

export function ConnectUxMockups() {
  const params = useSearchParams();
  const v = params.get('v') ?? 'now';
  const os = (params.get('os') ?? 'windows') as Os;
  return (
    <>
      <Behind chip={v === 'now' ? 'MAC アドレスを入力' : '接続'} />
      {v === 'now' && <Now />}
      {v === 'a' && <ProposalA os={os} guide={false} />}
      {v === 'a-guide' && <ProposalA os={os} guide />}
      {v === 'b' && <ProposalB resume={false} />}
      {v === 'b-resume' && <ProposalB resume />}
      {v === 'c' && <ProposalC connected={false} />}
      {v === 'c-connected' && <ProposalC connected />}
      {v === 'loading' && <Loader />}
    </>
  );
}
