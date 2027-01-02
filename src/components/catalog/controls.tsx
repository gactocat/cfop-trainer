'use client';

import { useState, type ReactNode } from 'react';
import type { CubeColour } from '@/lib/smart-cube/holding';
import type { ReplaySpeed } from '@/lib/replay-speed-store';
import { unsupportedReason } from '@/lib/smart-cube-store';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { PLL_IDS } from '@/types/pll';
import { AppStoreBadge } from '../AppStoreBadge';
import { CaseLabelButton, ShowLabelMenu, Tick } from '../CaseLabelMenus';
import { StepButtons } from '../CubeSteps';
import { ReplaySpeedControl } from '../ReplaySpeed';
import { FavoriteButton, PenaltySwitch } from '../SolvePenalty';
import { ShareButton } from '../SolveShare';
import { ShowAll } from '../ShowAll';
import { CubeConnection } from '../SolveToolbar';
import { TimerDigits, timerDigitsEm } from '../TimerDigits';
import { Swatches } from '../SolveSettings';
import {
  AlgorithmsIcon, buttonClass, BusyLabel, CopyButton, CopyText, CubeIcon, EditIcon, GearIcon, groupedIconButtonClass, GUIDE, ICON_GROUP, iconButtonClass, INPUT, INPUT_ROW, KeyHint, LINK, primaryIconButtonClass, Segmented, Select, signInButtonClass,
  Slider, StarIcon, NEXT_STEP, NextIcon, StopwatchIcon, Switch, TEXTAREA, type ButtonKind,
} from '../ui';
import { Still, useSay } from './frame';
import type { Say, Specimens } from './parts';
import { usePickingSample } from './picking';
import { CUBE_SOLVE, DNF_SOLVE, HAND_SOLVE, PLUS2_SOLVE, SCRAMBLE } from './sample';

const Said = ({ words }: { words: Say }) => useSay()(words);
const Button = ({ kind, disabled, children }: { kind: ButtonKind; disabled?: boolean; children: ReactNode }) => (
  <button type="button" disabled={disabled} className={buttonClass(kind)}>{children}</button>
);
const Glyph = ({ className, disabled, children }: { className: string; disabled?: boolean; children: ReactNode }) => (
  <button type="button" disabled={disabled} aria-label="Icon button" className={className}>{children}</button>
);
const SAVE: Say = ['保存', 'Save'], RETRY: Say = ['もう一度', 'Try again'], CHANGE: Say = ['編集', 'Edit'], REMOVE: Say = ['削除', 'Delete'];

function SegmentedSample({ kind }: { kind: 'normal' | 'icons' | 'mono' | 'swatches' | 'picker' | 'vertical' | 'none' | 'disabled' }) {
  const say = useSay();
  const [value, setValue] = useState<string | null>(kind === 'none' ? null : 'a');
  const swatch = (colour: string) => <span className="size-4 rounded-mark border border-zinc-400" style={{ backgroundColor: colour }} />;
  const options = kind === 'icons' || kind === 'picker' ? [{ value: 'a', icon: <AlgorithmsIcon />, name: 'List' }, { value: 'b', icon: <StopwatchIcon />, name: 'Timer' }, { value: 'c', icon: <CubeIcon />, name: 'Cube' }]
    : kind === 'mono' ? ['-', 'U', 'U2', "U'"].map((label, i) => ({ value: 'abcd'[i], label }))
    : kind === 'swatches' ? [['white', '#ffffff'], ['yellow', '#f5d83b'], ['green', '#43bd89']].map(([name, colour], i) => ({ value: 'abc'[i], icon: swatch(colour), name }))
    : kind === 'vertical' ? [say(['すべてのアルゴリズム', 'Every algorithm']), say(['星を付けたものだけ', 'Starred only'])].map((label, i) => ({ value: 'ab'[i], label }))
    : [say(['日', 'Day']), say(['週', 'Week']), say(['月', 'Month'])].map((label, i) => ({ value: 'abc'[i], label, disabled: kind === 'disabled' && i === 2 }));
  return <Segmented label={kind} value={value} options={options} onChange={setValue} vertical={kind === 'vertical'} mono={kind === 'mono'} swatches={kind === 'swatches'} picker={kind === 'picker'} />;
}

function SelectSample({ kind }: { kind: 'normal' | 'placeholder' | 'disabled' | 'long' }) {
  const say = useSay();
  const [value, setValue] = useState<string | null>(kind === 'placeholder' ? null : 'a');
  const options = [
    { value: 'a', label: kind === 'long' ? say(['とても長い名前の選択肢の例です', 'An option with a very long name']) : say(['日本語', 'Japanese']) },
    { value: 'b', label: say(['英語', 'English']) },
  ];
  return <Select label={kind} value={value} options={options} onChange={setValue} placeholder={say(['選ぶ', 'Choose'])} disabled={kind === 'disabled'} />;
}

function SwitchSample({ on, disabled }: { on: boolean; disabled?: boolean }) {
  const [checked, setChecked] = useState(on);
  return <Switch checked={checked} onChange={setChecked} label="Switch" disabled={disabled} />;
}

const FEW = [8, 12, 15] as const, MANY = Array.from({ length: 41 }, (_, i) => 50 + i * 5);
function SliderSample({ values, start, unit, disabled }: { values: readonly number[]; start: number; unit: string; disabled?: boolean }) {
  const [value, setValue] = useState(start);
  return <Slider values={values} value={value} onChange={setValue} format={(v) => `${v}${unit}`} disabled={disabled} />;
}

function TickSample({ on: first }: { on: boolean }) {
  const [on, setOn] = useState(first);
  return <button type="button" role="checkbox" aria-checked={on} aria-label="Tick box" onClick={() => setOn(!on)}><Tick on={on} /></button>;
}

const ALLOWED: Record<'normal' | 'narrowed', readonly CubeColour[]> = { normal: ['white', 'yellow', 'green', 'blue', 'red', 'orange'], narrowed: ['green', 'blue', 'red', 'orange'] };
function SwatchesSample({ kind, disabled }: { kind: 'normal' | 'narrowed'; disabled?: boolean }) {
  const say = useSay();
  const [value, setValue] = useState<CubeColour>('green');
  return <Swatches label={say(['正面', 'Front'])} value={value} allowed={(colour) => ALLOWED[kind].includes(colour)} onPick={setValue} disabled={disabled} />;
}

function StepsSample({ from = 3, play = false, quiet = false }: { from?: number; play?: boolean; quiet?: boolean }) {
  const [step, setStep] = useState(from);
  const [playing, setPlaying] = useState(false);
  return <StepButtons step={step} last={8} go={(to) => setStep(Math.max(0, Math.min(8, to)))} quiet={quiet} play={play ? { playing, toggle: () => setPlaying(!playing) } : undefined} />;
}

function PenaltySample({ record, shown }: { record: SolveRecord; shown?: boolean }) {
  const digits = record.penalty === 'dnf' ? { text: 'DNF' } : { ms: record.ms + (record.penalty === 'plus2' ? 2000 : 0) };
  return (
    <Still>
      <div className="relative flex h-24 w-72 items-end justify-center pb-area text-[3.5rem] leading-none">
        <TimerDigits size="inherit" {...digits} />
        <div className="absolute inset-0 top-[1.25rem]"><PenaltySwitch record={record} em={timerDigitsEm(digits)} shown={shown} /></div>
      </div>
    </Still>
  );
}

function SpeedSample() {
  const [speed, setSpeed] = useState<ReplaySpeed>(1);
  return <ReplaySpeedControl speed={speed} setSpeed={setSpeed} />;
}

function InputSample({ kind }: { kind: 'empty' | 'filled' | 'disabled' | 'row' | 'textarea' }) {
  const say = useSay();
  const props = { 'aria-label': kind, placeholder: say(['名前', 'Name']), defaultValue: kind === 'empty' ? '' : "R U R' U'", disabled: kind === 'disabled' };
  return kind === 'textarea' ? <textarea rows={3} className={TEXTAREA} {...props} /> : <input className={kind === 'row' ? INPUT_ROW : INPUT} {...props} />;
}

function LabelMenuSample({ view }: { view: string }) {
  return <ShowLabelMenu practice="pll" total={PLL_IDS.length} picking={usePickingSample(view)} />;
}

/** Nothing where the browser has no Bluetooth (Safari), as on its screens. */
function Connection() {
  const say = useSay();
  return unsupportedReason() === null ? <Still><CubeConnection /></Still> : <span className={GUIDE}>{say(['このブラウザでは出ない。', 'Not shown in this browser.'])}</span>;
}

function StoreBadge({ picture }: { picture?: boolean }) {
  const say = useSay();
  return process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? <span className={GUIDE}>{say(['アプリでは出ない。', 'Not shown in the app.'])}</span> : <AppStoreBadge picture={picture} />;
}

export const CONTROLS: Specimens<'controls', ReactNode> = {
  button: {
    primary: <Button kind="primary"><Said words={SAVE} /></Button>, secondary: <Button kind="secondary"><Said words={RETRY} /></Button>, plain: <Button kind="plain"><Said words={CHANGE} /></Button>,
    danger: <Button kind="danger"><Said words={REMOVE} /></Button>,
    on: <Button kind="on">+2</Button>, 'on-words': <Button kind="on"><Said words={['練習中 3', 'Learning 3']} /></Button>, google: <Button kind="google">Google</Button>, apple: <Button kind="apple">Apple</Button>,
    'sign-in': <div className="w-full max-w-xs"><button type="button" className={signInButtonClass('primary')}><Said words={['ログイン', 'Sign in']} /></button></div>,
    'next-step': <button type="button" className={`${buttonClass('primary')} ${NEXT_STEP}`}><Said words={['次へ', 'Next']} /><NextIcon /></button>,
    icon: <Button kind="secondary"><StopwatchIcon /><Said words={['タイマー', 'Timer']} /></Button>, disabled: <Button kind="primary" disabled><Said words={SAVE} /></Button>,
    busy: <Button kind="primary"><BusyLabel busy><Said words={SAVE} /></BusyLabel></Button>, long: <Button kind="secondary"><Said words={['お気に入りの記録だけを表示', 'Show favourite records only']} /></Button>,
  },
  'show-all': { normal: <Still><ShowAll data-ui="ShowAll" href="/stats/oll"><Said words={['すべて見る (21)', 'Show all (21)']} /></ShowAll></Still> },
  'key-hint': { normal: <Button kind="primary"><Said words={['次へ', 'Next']} /><KeyHint>Space</KeyHint></Button> },
  'icon-button': {
    secondary: <Glyph className={iconButtonClass('secondary')}><GearIcon /></Glyph>, plain: <Glyph className={iconButtonClass()}><EditIcon /></Glyph>,
    starred: <Glyph className={iconButtonClass('starred')}><StarIcon filled /></Glyph>, on: <Glyph className={iconButtonClass('plain', true)}><GearIcon /></Glyph>,
    disabled: <Glyph className={iconButtonClass('secondary')} disabled><GearIcon /></Glyph>,
  },
  'icon-group': {
    group: <div className={ICON_GROUP}><Glyph className={groupedIconButtonClass()}><StarIcon filled={false} className="size-5" /></Glyph><Glyph className={groupedIconButtonClass()}><GearIcon /></Glyph></div>,
    pressed: <div className={ICON_GROUP}><Glyph className={groupedIconButtonClass(true)}><GearIcon /></Glyph></div>,
    primary: <Glyph className={primaryIconButtonClass()}><StopwatchIcon className="size-5" /></Glyph>,
  },
  link: {
    normal: <button type="button" className={`${LINK} text-read`}><Said words={['サポート', 'Support']} /></button>,
    disabled: <button type="button" disabled className={`${LINK} text-read`}><Said words={['つなぎ直す', 'Reconnect']} /></button>,
  },
  copy: { button: <CopyButton text={SCRAMBLE} />, text: <CopyText text="AB:12:34:56:78:9A" />, long: <CopyText text={SCRAMBLE} className="w-full" /> },
  segmented: {
    normal: <SegmentedSample kind="normal" />, icons: <SegmentedSample kind="icons" />, mono: <SegmentedSample kind="mono" />, swatches: <SegmentedSample kind="swatches" />, picker: <SegmentedSample kind="picker" />,
    vertical: <div className="max-w-xs"><SegmentedSample kind="vertical" /></div>, none: <SegmentedSample kind="none" />, disabled: <SegmentedSample kind="disabled" />,
  },
  select: { normal: <SelectSample kind="normal" />, placeholder: <SelectSample kind="placeholder" />, disabled: <SelectSample kind="disabled" />, long: <SelectSample kind="long" /> },
  switch: { on: <SwitchSample on />, off: <SwitchSample on={false} />, disabled: <SwitchSample on={false} disabled /> },
  slider: { stops: <SliderSample values={FEW} start={12} unit="s" />, many: <SliderSample values={MANY} start={100} unit="%" />, disabled: <SliderSample values={FEW} start={12} unit="s" disabled /> },
  checkbox: { on: <TickSample on />, off: <TickSample on={false} /> },
  input: {
    empty: <div className="w-44"><InputSample kind="empty" /></div>, filled: <div className="w-44"><InputSample kind="filled" /></div>, disabled: <div className="w-44"><InputSample kind="disabled" /></div>,
    row: <div className="w-44"><InputSample kind="row" /></div>, textarea: <div className="w-full max-w-sm"><InputSample kind="textarea" /></div>,
  },
  'label-menu': { all: <LabelMenuSample view="all" />, label: <LabelMenuSample view="learning" />, long: <LabelMenuSample view="long" /> },
  'label-button': { normal: <Still><CaseLabelButton practice="pll" caseId="T" name="T Perm" /></Still> },
  swatches: { normal: <SwatchesSample kind="normal" />, narrowed: <SwatchesSample kind="narrowed" />, disabled: <SwatchesSample kind="normal" disabled /> },
  steps: { normal: <StepsSample />, play: <StepsSample play />, quiet: <StepsSample quiet />, start: <StepsSample from={0} /> },
  'replay-speed': { normal: <SpeedSample /> },
  penalty: {
    off: <PenaltySample record={HAND_SOLVE} />, plus2: <PenaltySample record={PLUS2_SOLVE} />, dnf: <PenaltySample record={DNF_SOLVE} />, open: <PenaltySample record={HAND_SOLVE} shown />,
  },
  favourite: { off: <Still><FavoriteButton record={HAND_SOLVE} /></Still>, on: <Still><FavoriteButton record={PLUS2_SOLVE} /></Still> },
  share: { normal: <Still><ShareButton record={CUBE_SOLVE} from="record" /></Still> },
  'cube-connection': { now: <Connection /> },
  'app-store-badge': { normal: <StoreBadge />, words: <StoreBadge picture={false} /> },
};
