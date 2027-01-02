'use client';

import Image from 'next/image';
import { useRef, type CSSProperties, type ReactNode } from 'react';
import { STICKER_COLOURS, type StickerColour } from '@/lib/cube-colors';
import { MOTION } from '@/lib/timer-motion';
import { BrandStack } from '../BrandName';
import { SECTION_ICON } from '../HomeSettings';
import { BOOK_ICON } from '../PageIntro';
import { SelectIcon } from '../SelectIcon';
import { ShuffleIcon } from '../ShuffleIcon';
import { RecordsIcon } from '../SolveRecordsButton';
import { StageMark } from '../SolveStages';
import { StatsIcon } from '../StatsIcon';
import {
  AlgorithmsIcon, buttonClass, BusyLabel, ChevronIcon, CloseIcon, CopyIcon, CubeIcon, DeleteIcon, EditIcon, ERROR_TEXT, GearIcon, GOOD_TEXT, Loader, LoaderArea, NeighbourIcon, NextIcon,
  NOTICE_TEXT, PauseIcon, PlayIcon, ReplayIcon, SkipIcon, SlipIcon, SmartCubeIcon, StarIcon, StopIcon, StopwatchIcon,
} from '../ui';
import type { Specimens } from './parts';

const Words = ({ className }: { className: string }) => <span className={`text-read font-medium ${className}`}>あア Aa 12.34</span>;
const Face = ({ className }: { className: string }) => <span className={`h-10 w-20 rounded-control border border-zinc-300 dark:border-zinc-700 ${className}`} />;
const Sticker = ({ colour }: { colour: StickerColour }) => <span className="size-9 rounded-control border border-zinc-300 dark:border-zinc-700" style={{ backgroundColor: STICKER_COLOURS[colour] }} />;
const Size = ({ className }: { className: string }) => <span className={className}>あア Aa 12.34</span>;
const Corner = ({ className }: { className: string }) => <span className={`h-12 w-20 border border-zinc-400 bg-surface dark:border-zinc-600 ${className}`} />;
const Height = ({ className }: { className: string }) => <span className={`w-16 rounded-control border border-zinc-400 bg-surface dark:border-zinc-600 ${className}`} />;
const Gap = ({ className }: { className: string }) => <span className={`flex ${className}`}>{[0, 1].map((i) => <span key={i} className="h-7 w-8 rounded-mark bg-zinc-300 dark:bg-zinc-600" />)}</span>;
const Drawn = ({ children }: { children: ReactNode }) => <span className="flex size-9 items-center justify-center rounded-control border border-zinc-200 text-body dark:border-zinc-800">{children}</span>;

/** One of the motion's three ways, played again as it is pressed. */
function Motion({ way }: { way: 'move' | 'change' | 'come' }) {
  const box = useRef<HTMLSpanElement>(null);
  const play = () => {
    const [was, is] = [...box.current!.children];
    const fade = (element: Element, frames: Keyframe[], duration: number, delay = 0) => element.animate(frames, { duration, delay, easing: MOTION.easing, fill: 'both' });
    if (way === 'move') return void fade(is, [{ transform: 'translateX(-7rem) scale(0.7)' }, { transform: 'none' }], MOTION.moveMs);
    fade(was, [{ opacity: 1 }, { opacity: 0 }], MOTION.outMs);
    fade(is, [{ opacity: 0, transform: way === 'come' ? `translateY(${MOTION.wayPx}px)` : 'none' }, { opacity: 1, transform: 'none' }], MOTION.inMs, MOTION.afterMs);
  };
  const values = way === 'move' ? `${MOTION.moveMs} ms` : `${MOTION.outMs} ms, ${MOTION.inMs} ms (+${MOTION.afterMs})`;
  return (
    <button type="button" onClick={play} className="flex flex-col items-center gap-item rounded-control p-item">
      <span ref={box} className="relative flex h-10 w-40 items-center justify-end text-lead font-semibold text-body">
        <span aria-hidden className={`absolute right-0 opacity-0 ${way === 'come' ? 'text-faint' : ''}`}>{way === 'move' ? '' : '0.000'}</span>
        <span className="origin-left">12.345</span>
      </span>
      <span className="font-mono text-note text-faint">{MOTION.easing} {values}</span>
    </button>
  );
}

/** The mark's height, which the name beside it follows. */
const height = (px: number) => ({ '--h': `${px}px` }) as CSSProperties;
const Logo = () => <Image src="/logo.svg" alt="" width={100} height={98} className="h-[var(--h)] w-auto shrink-0" />;

export const BASICS: Specimens<'basics', ReactNode> = {
  'text-colour': {
    body: <Words className="text-body" />, secondary: <Words className="text-secondary" />, faint: <Words className="text-faint" />,
    good: <Words className={GOOD_TEXT} />, error: <Words className={ERROR_TEXT} />,
    notice: <Words className={NOTICE_TEXT} />,
  },
  'surface-colour': {
    page: <Face className="bg-zinc-50 dark:bg-zinc-950" />, 'surface-inset': <Face className="bg-surface-inset" />, surface: <Face className="bg-surface" />, primary: <Face className="bg-emerald-600" />,
  },
  'sticker-colour': {
    white: <Sticker colour="white" />, yellow: <Sticker colour="yellow" />, green: <Sticker colour="green" />, blue: <Sticker colour="blue" />, red: <Sticker colour="red" />, orange: <Sticker colour="orange" />,
  },
  'stage-colour': {
    cross: <StageMark stage="cross" />, f2l1: <StageMark stage="f2l1" />, f2l2: <StageMark stage="f2l2" />, f2l3: <StageMark stage="f2l3" />, f2l4: <StageMark stage="f2l4" />, oll: <StageMark stage="oll" />, pll: <StageMark stage="pll" />,
    faint: <StageMark stage="oll" faint />, tall: <span className="flex h-10"><StageMark stage="oll" tall /></span>,
  },
  'text-size': {
    note: <Size className="text-note" />, read: <Size className="text-read" />, lead: <Size className="text-lead" />, hero: <Size className="text-hero" />,
  },
  corner: {
    mark: <Corner className="rounded-mark" />, control: <Corner className="rounded-control" />, surface: <Corner className="rounded-surface" />, full: <Corner className="rounded-full" />,
  },
  height: { control: <Height className="h-control" />, row: <Height className="h-row" /> },
  spacing: { pair: <Gap className="gap-pair" />, item: <Gap className="gap-item" />, part: <Gap className="gap-part" />, area: <Gap className="gap-area" />, group: <Gap className="gap-group" /> },
  motion: { move: <Motion way="move" />, change: <Motion way="change" />, come: <Motion way="come" /> },
  icon: {
    close: <Drawn><CloseIcon /></Drawn>, edit: <Drawn><EditIcon /></Drawn>, delete: <Drawn><DeleteIcon /></Drawn>, 'star-off': <Drawn><StarIcon filled={false} /></Drawn>, 'star-on': <Drawn><StarIcon filled /></Drawn>,
    copy: <Drawn><CopyIcon /></Drawn>, gear: <Drawn><GearIcon /></Drawn>, chevron: <Drawn><ChevronIcon /></Drawn>, previous: <Drawn><NeighbourIcon side="previous" /></Drawn>, next: <Drawn><NeighbourIcon side="next" /></Drawn>,
    'next-arrow': <Drawn><NextIcon /></Drawn>, play: <Drawn><PlayIcon /></Drawn>, pause: <Drawn><PauseIcon /></Drawn>, stop: <Drawn><StopIcon /></Drawn>, replay: <Drawn><ReplayIcon /></Drawn>, skip: <Drawn><SkipIcon /></Drawn>,
    shuffle: <Drawn><ShuffleIcon /></Drawn>, select: <Drawn><SelectIcon className="size-4" /></Drawn>, stopwatch: <Drawn><StopwatchIcon /></Drawn>, algorithms: <Drawn><AlgorithmsIcon /></Drawn>, cube: <Drawn><CubeIcon /></Drawn>,
    'smart-cube': <Drawn><SmartCubeIcon /></Drawn>, drills: <Drawn>{SECTION_ICON.drills}</Drawn>, stats: <Drawn><StatsIcon /></Drawn>, records: <Drawn><RecordsIcon /></Drawn>, book: <Drawn>{BOOK_ICON}</Drawn>, slip: <Drawn><SlipIcon /></Drawn>,
  },
  brand: {
    header: <span className="flex items-center gap-item" style={height(36)}><Logo /><BrandStack label="CFOP Trainer" /></span>,
    home: <span className="flex items-center gap-area" style={height(68)}><Logo /><BrandStack label="CFOP Trainer" /></span>,
  },
  loader: {
    small: <Loader className="size-4" />, normal: <Loader />, area: <div className="w-full rounded-surface border border-dashed border-zinc-300 dark:border-zinc-700"><LoaderArea className="h-20" /></div>,
    busy: <button type="button" className={buttonClass('primary')} aria-busy><BusyLabel busy>保存</BusyLabel></button>,
  },
};
