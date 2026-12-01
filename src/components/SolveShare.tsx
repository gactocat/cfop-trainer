'use client';

import Image from 'next/image';
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import type { Frame } from '@/lib/smart-cube/holding';
import { modeRecordStages, recordScrambled } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { elementPng, shareImage } from '@/lib/share-image';
import { BrandStack } from './BrandName';
import { TimerBadge, useRecordedAt } from './SolveRecords';
import { ScramblePanel, SolveFigures } from './SolveScreens';
import { SolveStages } from './SolveStages';
import { TimerDigits } from './TimerDigits';
import { Icon, iconButtonClass, Loader } from './ui';
import { cubeStill } from './VirtualCube';

// A solve's result as one image to share (X and the like), 4:5 so the
// timeline shows it whole: the cube as scrambled beside the time, large,
// and its figures, then the scramble in its panel (as on the result, without
// Try again) and the stages' table with each stage's moves (without play),
// so every move is there to read; a solve timed by hand, with no stages,
// has its time larger above a larger cube and the same Scramble panel. The
// app's logo and when it was solved at the top, the site at the foot. Drawn
// with the result's own parts, in the app's theme and language, on a card
// of fixed size kept out of sight while the image is made.

/** The card's size in CSS pixels, and the image's width (its height in proportion). */
const CARD = { width: 720, height: 900 };
const IMAGE = 1080;
/** Where the app is, as the image and the post's text give it: a link, so it reads as one. */
const SITE = 'https://cfop.app';
/** The cube's image, in pixels (drawn smaller on the card, so it stays sharp). */
const CUBE_PIXELS = 600;

function ShareTime({ record, size }: { record: SolveRecord; size: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      {record.penalty === 'dnf' ? <TimerDigits text="DNF" size={size} />
        : <TimerDigits ms={record.penalty === 'plus2' ? record.ms + 2000 : record.ms} suffix={record.penalty === 'plus2' ? '+' : undefined} size={size} />}
      {record.penalty === 'dnf' && <span className="font-mono text-sm tabular-nums text-zinc-500 dark:text-zinc-400">({formatTimerTime(record.ms)})</span>}
    </div>
  );
}

function CubeImage({ src, className }: { src: string | null; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a data URL drawn for the image
  return src ? <img src={src} alt="" className={`shrink-0 dark:drop-shadow-[0_0_1px_rgb(255_255_255/0.35)] ${className}`} /> : <span className={`shrink-0 ${className}`} />;
}

/** The share image's card, CARD in CSS pixels. */
function ShareCard({ record, cube, ref }: { record: SolveRecord; cube: string | null; ref: (element: HTMLDivElement | null) => void }) {
  const when = useRecordedAt(record, 'long');
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  const staged = stages.length > 0;
  return (
    <div ref={ref} data-ui="ShareCard" style={{ width: CARD.width, height: CARD.height }}
      className="flex flex-col gap-3 bg-white p-6 font-sans text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
      <div className="flex items-start justify-between">
        <span className="flex shrink-0 items-center gap-1.5" style={{ '--h': '28px' } as CSSProperties}>
          {/* Eager: a lazy image out of sight would never load. */}
          <Image src="/logo.svg" alt="" width={29} height={28} loading="eager" className="h-[var(--h)] w-auto shrink-0" />
          <BrandStack label="CFOP Trainer" />
        </span>
        <div className="flex flex-col items-end gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="tabular-nums">{when}</span>
          <TimerBadge record={record} />
        </div>
      </div>
      {staged ? (
        <div className="flex items-center gap-6">
          <CubeImage src={cube} className="size-44" />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-4">
            <ShareTime record={record} size="text-[6.5rem]" />
            <SolveFigures record={record} />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-evenly">
          <div className="flex w-full flex-col items-center gap-5">
            <ShareTime record={record} size="text-[8.5rem]" />
            <SolveFigures record={record} />
          </div>
          <CubeImage src={cube} className="size-72" />
        </div>
      )}
      {/* The result's Scramble panel, as wide as the card. */}
      <div className="[&>section]:max-w-none"><ScramblePanel scramble={record.scramble} /></div>
      {staged && <SolveStages record={record} className="max-w-none" />}
      <div className="mt-auto flex justify-center">
        <span className="font-mono text-sm font-medium text-zinc-500 dark:text-zinc-400">{SITE}</span>
      </div>
    </div>
  );
}

const SHARE_ICON = (
  <Icon>
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" />
  </Icon>
);

/** The time as the image gives it: 12.345, 15.872+ with +2, DNF. */
function shareTime(record: SolveRecord): string {
  if (record.penalty === 'dnf') return 'DNF';
  return record.penalty === 'plus2' ? `${formatTimerTime(record.ms + 2000)}+` : formatTimerTime(record.ms);
}

/** The image's file name, from when the solve was recorded: cfop-trainer-20261130-2114.png. */
function fileName(record: SolveRecord): string {
  const at = new Date(record.recordedAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return `cfop-trainer-${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}.png`;
}

/**
 * Shares a solve's result as an image (ShareCard): an icon button that,
 * pressed, makes the image (the loader in the icon's place meanwhile, so
 * nothing moves) and hands it to the share sheet with a short line for the
 * post (the time and the site's link), or saves it where there is none
 * (share-image.ts). The image made is kept for the same solve,
 * theme and language, so pressing again shares it at once.
 */
export function ShareButton({ record, size = 'md', className = '' }: { record: SolveRecord; size?: 'md' | 'sm'; className?: string }) {
  const { t } = useT();
  // A solve timed by hand is shown held as the scramble orientation set for its kind, as on its result.
  const { frame } = useSolveSettings(record.event);
  const [card, setCard] = useState<{ cube: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const made = useRef<{ key: string; file: File } | null>(null);
  const drawn = useRef<((element: HTMLDivElement) => void) | null>(null);

  const make = async (fallback: Frame): Promise<File> => {
    const scrambled = recordScrambled(record, fallback);
    const cube = scrambled ? await cubeStill(scrambled.state, scrambled.frame, CUBE_PIXELS).catch(() => null) : null;
    const element = await new Promise<HTMLDivElement>((resolve) => {
      drawn.current = resolve;
      setCard({ cube });
    });
    try {
      const png = await elementPng(element, IMAGE);
      return new File([png], fileName(record), { type: 'image/png' });
    } finally {
      drawn.current = null;
      setCard(null);
    }
  };

  const press = async () => {
    if (busy) return;
    const html = document.documentElement;
    const key = [record.id, record.penalty ?? '', html.dataset.theme ?? '', html.lang].join('|');
    let file = made.current?.key === key ? made.current.file : null;
    if (!file) {
      setBusy(true);
      try {
        file = await make(frame);
        made.current = { key, file };
      } catch (error) {
        console.warn('The share image could not be made', error);
        return;
      } finally {
        setBusy(false);
      }
    }
    await shareImage(file, t('solve.share.text', { time: shareTime(record), url: SITE })).catch((error) => console.warn('The share image could not be shared', error));
  };

  return (
    <>
      <button data-ui="SolveShare.button" type="button" onClick={() => void press()} aria-busy={busy || undefined}
        aria-label={t('solve.share')} title={t('solve.share')} className={`${iconButtonClass('ghost', false, size)} ${className}`}>
        {busy ? <Loader className="size-4 text-[#43bd89]" label={t('solve.share')} /> : SHARE_ICON}
      </button>
      {card && createPortal(
        // Out of sight while the image is drawn from it.
        <div aria-hidden inert className="pointer-events-none fixed top-0 left-[-10000px]">
          <ShareCard record={record} cube={card.cube} ref={(element) => { if (element) drawn.current?.(element); }} />
        </div>,
        document.body,
      )}
    </>
  );
}
