'use client';

import Image from 'next/image';
import type { CSSProperties, ReactNode } from 'react';
import { STICKER_COLOURS, type StickerColour } from '@/lib/cube-colors';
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
  NOTICE_TEXT, PauseIcon, PlayIcon, RECOGNITION_TEXT, ReplayIcon, SkipIcon, SlipIcon, SmartCubeIcon, StarIcon, StopIcon, StopwatchIcon,
} from '../ui';
import type { Specimens } from './parts';

const Words = ({ className }: { className: string }) => <span className={`text-read font-medium ${className}`}>あア Aa 12.34</span>;
const Face = ({ className }: { className: string }) => <span className={`h-10 w-20 rounded-control border border-zinc-300 dark:border-zinc-700 ${className}`} />;
const Sticker = ({ colour }: { colour: StickerColour }) => <span className="size-9 rounded-control border border-zinc-300 dark:border-zinc-700" style={{ backgroundColor: STICKER_COLOURS[colour] }} />;
const Size = ({ className }: { className: string }) => <span className={className}>あア Aa 12.34</span>;
const Corner = ({ className }: { className: string }) => <span className={`h-12 w-20 border border-zinc-400 bg-surface dark:border-zinc-600 ${className}`} />;
const Height = ({ className }: { className: string }) => <span className={`w-16 rounded-control border border-zinc-400 bg-surface dark:border-zinc-600 ${className}`} />;
const Gap = ({ px }: { px: number }) => <span className="h-7 rounded-mark bg-zinc-300 dark:bg-zinc-600" style={{ width: px }} />;
const Drawn = ({ children }: { children: ReactNode }) => <span className="flex size-9 items-center justify-center rounded-control border border-zinc-200 text-body dark:border-zinc-800">{children}</span>;

/** The mark's height, which the name beside it follows. */
const height = (px: number) => ({ '--h': `${px}px` }) as CSSProperties;
const Logo = () => <Image src="/logo.svg" alt="" width={100} height={98} className="h-[var(--h)] w-auto shrink-0" />;

export const BASICS: Specimens<'basics', ReactNode> = {
  'text-colour': {
    body: <Words className="text-body" />, secondary: <Words className="text-secondary" />, faint: <Words className="text-faint" />,
    good: <Words className={GOOD_TEXT} />, error: <Words className={ERROR_TEXT} />, recognition: <span data-recog="now"><Words className={RECOGNITION_TEXT} /></span>,
    'recognition-a': <span data-recog="a"><Words className={RECOGNITION_TEXT} /></span>, 'recognition-b': <span data-recog="b"><Words className={RECOGNITION_TEXT} /></span>,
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
    small: <Loader className="size-4" />, normal: <Loader />, area: <div className="w-full rounded-surface border border-dashed border-zinc-300 dark:border-zinc-700"><LoaderArea className="h-20" /></div>,
    busy: <button type="button" className={buttonClass('primary')} aria-busy><BusyLabel busy>保存</BusyLabel></button>,
  },
};
