'use client';

import Image from 'next/image';
import type { CSSProperties, ReactNode } from 'react';
import { STICKER_COLOURS, type StickerColour } from '@/lib/cube-colors';
import { BrandStack } from '../BrandName';
import { SECTION_ICON } from '../HomeSettings';
import { BOOK_ICON } from '../PageIntro';
import { SelectIcon } from '../SelectIcon';
import { ShuffleIcon } from '../ShuffleIcon';
import { BAD_TEXT, GOOD_TEXT } from '../SolveEvaluation';
import { RecordsIcon } from '../SolveRecordsButton';
import { StageMark } from '../SolveStages';
import { StatsIcon } from '../StatsIcon';
import {
  AlgorithmsIcon, buttonClass, BusyLabel, ChevronIcon, CloseIcon, CopyIcon, CubeIcon, DeleteIcon, EditIcon, GearIcon, Loader, LoaderArea, NeighbourIcon, NextIcon,
  PauseIcon, PlayIcon, RECOGNITION_TEXT, ReplayIcon, SkipIcon, SlipIcon, SmartCubeIcon, StarIcon, StopIcon, StopwatchIcon,
} from '../ui';
import type { Specimens } from './parts';

const Words = ({ className }: { className: string }) => <span className={`text-sm font-medium ${className}`}>あア Aa 12.34</span>;
const Face = ({ className }: { className: string }) => <span className={`h-10 w-20 rounded-md border border-zinc-300 dark:border-zinc-700 ${className}`} />;
const Sticker = ({ colour }: { colour: StickerColour }) => <span className="size-9 rounded-md border border-zinc-300 dark:border-zinc-700" style={{ backgroundColor: STICKER_COLOURS[colour] }} />;
const Size = ({ className }: { className: string }) => <span className={className}>あア Aa 12.34</span>;
const Corner = ({ className }: { className: string }) => <span className={`h-12 w-20 border border-zinc-400 bg-surface dark:border-zinc-600 ${className}`} />;
const Height = ({ px }: { px: number }) => <span className="rounded-sm bg-zinc-300 dark:bg-zinc-700" style={{ width: 64, height: px }} />;
const Gap = ({ px }: { px: number }) => <span className="h-7 rounded-[3px] bg-zinc-300 dark:bg-zinc-600" style={{ width: px }} />;
const Drawn = ({ children }: { children: ReactNode }) => <span className="flex size-9 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 dark:border-zinc-800 dark:text-zinc-200">{children}</span>;

/** The mark's height, which the name beside it follows. */
const height = (px: number) => ({ '--h': `${px}px` }) as CSSProperties;
const Logo = () => <Image src="/logo.svg" alt="" width={100} height={98} className="h-[var(--h)] w-auto shrink-0" />;

export const BASICS: Specimens<'basics', ReactNode> = {
  'text-colour': {
    body: <Words className="text-zinc-900 dark:text-zinc-50" />, secondary: <Words className="text-zinc-600 dark:text-zinc-300" />, faint: <Words className="text-zinc-500 dark:text-zinc-400" />,
    good: <Words className={GOOD_TEXT} />, bad: <Words className={BAD_TEXT} />, hint: <Words className="text-amber-700 dark:text-amber-300" />,
    error: <Words className="text-rose-600 dark:text-rose-400" />, recognition: <Words className={RECOGNITION_TEXT} />,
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
    '10px': <Size className="text-[10px]" />, '11px': <Size className="text-[11px]" />, 'text-xs': <Size className="text-xs" />, '13px': <Size className="text-[13px]" />,
    'text-sm': <Size className="text-sm" />, 'text-base': <Size className="text-base" />, 'text-lg': <Size className="text-lg" />, 'text-2xl': <Size className="text-2xl" />,
  },
  corner: {
    rounded: <Corner className="rounded" />, 'rounded-md': <Corner className="rounded-md" />, 'rounded-lg': <Corner className="rounded-lg" />, 'rounded-xl': <Corner className="rounded-xl" />,
    'rounded-2xl': <Corner className="rounded-2xl" />, 'rounded-full': <Corner className="rounded-full" />,
  },
  height: { '18px': <Height px={18} />, '28px': <Height px={28} />, '32px': <Height px={32} />, '44px': <Height px={44} />, '56px': <Height px={56} /> },
  spacing: { '6px': <Gap px={6} />, '8px': <Gap px={8} />, '12px': <Gap px={12} />, '16px': <Gap px={16} />, '24px': <Gap px={24} />, '32px': <Gap px={32} /> },
  icon: {
    close: <Drawn><CloseIcon /></Drawn>, edit: <Drawn><EditIcon /></Drawn>, delete: <Drawn><DeleteIcon /></Drawn>, 'star-off': <Drawn><StarIcon filled={false} /></Drawn>, 'star-on': <Drawn><StarIcon filled /></Drawn>,
    copy: <Drawn><CopyIcon /></Drawn>, gear: <Drawn><GearIcon /></Drawn>, chevron: <Drawn><ChevronIcon /></Drawn>, previous: <Drawn><NeighbourIcon side="previous" /></Drawn>, next: <Drawn><NeighbourIcon side="next" /></Drawn>,
    'next-arrow': <Drawn><NextIcon /></Drawn>, play: <Drawn><PlayIcon /></Drawn>, pause: <Drawn><PauseIcon /></Drawn>, stop: <Drawn><StopIcon /></Drawn>, replay: <Drawn><ReplayIcon /></Drawn>, skip: <Drawn><SkipIcon /></Drawn>,
    shuffle: <Drawn><ShuffleIcon /></Drawn>, select: <Drawn><SelectIcon className="size-4" /></Drawn>, stopwatch: <Drawn><StopwatchIcon /></Drawn>, algorithms: <Drawn><AlgorithmsIcon /></Drawn>, cube: <Drawn><CubeIcon /></Drawn>,
    'smart-cube': <Drawn><SmartCubeIcon /></Drawn>, drills: <Drawn>{SECTION_ICON.drills}</Drawn>, stats: <Drawn><StatsIcon /></Drawn>, records: <Drawn><RecordsIcon /></Drawn>, book: <Drawn>{BOOK_ICON}</Drawn>, slip: <Drawn><SlipIcon /></Drawn>,
  },
  brand: {
    header: <span className="flex items-center gap-2" style={height(36)}><Logo /><BrandStack label="CFOP Trainer" /></span>,
    home: <span className="flex items-center gap-4" style={height(68)}><Logo /><BrandStack label="CFOP Trainer" /></span>,
  },
  loader: {
    small: <Loader className="size-4" />, normal: <Loader />, area: <div className="w-full rounded-md border border-dashed border-zinc-300 dark:border-zinc-700"><LoaderArea className="h-20" /></div>,
    busy: <button type="button" className={buttonClass('primary')} aria-busy><BusyLabel busy>保存</BusyLabel></button>,
  },
};
