'use client';

import { Capacitor } from '@capacitor/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSeekGesture } from '@/hooks/useReplaySeek';
import { copyText, shortLink } from '@/lib/share-link/short-link';
import { SITE } from '@/lib/share-image/payload';
import { colourFrame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { solveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { filmedRecord } from '@/lib/solve/video-solve';
import type { VideoFrameInfo } from '@/lib/video-frames/frame-source';
import { quartersTo, sideChoices, turnedHolds, type CameraSide } from '@/lib/video-reader/camera-side';
import { ReadError } from '@/lib/video-reader/read-error';
import type { VideoRead } from '@/lib/video-reader/reader-client';
import type { Range, VideoSolveFound } from '@/lib/video-reader/several';
import { sureOfTurns } from '@/lib/video-reader/sureness';
import { SolveResult } from './SolveScreens';
import { buttonClass, ChevronIcon, INPUT, Loader, MarkChip, Segmented, SettingRow, SettingsGroup } from './ui';
import type { VideoSolveWords } from './video-solve-words';

// One solve of a video (VideoSolve): where it starts and ends, which side of
// the cube the camera sees, its scramble where it is known, and the result
// with its replay and its link.

/** One of the list: found, or added by hand and not read yet. */
export interface VideoItem {
  key: number;
  range: Range;
  solve: VideoSolveFound | null;
  byHand: boolean;
  /** The one its turns lead from. */
  scramble?: string;
}
export const isConfirmed = ({ solve, scramble }: VideoItem) => !!scramble && !!solve && sureOfTurns(solve);
export const secondsText = (time: number) => time.toFixed(1);

const WHITE_GREEN = { top: 'white', front: 'green' } as const;

/** Its record: on its own scramble where its turns lead from that, else on one that leads to where it was seen. */
function recordOf({ solve, scramble, byHand }: VideoItem, direction: number, info: VideoFrameInfo): SolveRecord | null {
  if (!solve) return null;
  const filmed = info.filmed && info.filmed > 0 && info.filmed <= Date.now() ? new Date(info.filmed) : undefined;
  const read = { ...solve, holds: turnedHolds(solve.holds, quartersTo(solve.side, direction)), scrambleHolding: WHITE_GREEN, ...(!byHand && { clock: undefined }) };
  const own = scramble ? filmedRecord({ ...read, scramble }, filmed) : null;
  return (own?.solved ? own : filmedRecord(read, filmed))?.record ?? null;
}

/** What is being read, or came of it. */
type Now = { going: 'range' | 'scramble'; part: number } | { said: string; of: 'range' | 'scramble'; bad: boolean } | null;

export function VideoSolveOne({ item, number, words, session: { read, info, path }, direction, onDirection, onChange, onBack }: {
  item: VideoItem;
  number: number;
  words: VideoSolveWords;
  session: { read: VideoRead; info: VideoFrameInfo; path: string };
  direction: number;
  onDirection: (direction: number) => void;
  onChange: (item: VideoItem) => void;
  onBack: () => void;
}) {
  const { solve, range } = item;
  const [now, setNow] = useState<Now>(null);
  const [editing, setEditing] = useState(!solve);
  const [typed, setTyped] = useState(item.scramble ?? '');
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  const record = useMemo(() => recordOf(item, direction, info), [item, direction, info]);
  const choices = useMemo(() => (solve ? sideChoices(direction) : []), [solve, direction]);
  const going = now && 'going' in now ? now : null;

  const readAgain = async (of: 'range' | 'scramble', range: Range, byHand: boolean, scramble?: string) => {
    setNow({ going: of, part: 0 });
    let said = '', bad = false;
    try {
      const found = await read.one({ range, byHand, scramble }, (part) => { if (here.current) setNow({ going: of, part }); });
      const leads = !!scramble && found.lead !== undefined;
      // A scramble that it does not lead from is the wrong one, or it was read wrong: what was read before stays.
      if (of === 'range' || leads) onChange({ ...item, range: found.range, solve: found, byHand, scramble: leads ? scramble : undefined });
      if (scramble) [said, bad] = !leads ? [words.notJoined, true] : sureOfTurns(found) ? [words.joined, false] : [words.unclear, true];
      if (here.current && of === 'range') setEditing(false);
    } catch (error) {
      if (!(error instanceof ReadError)) console.warn('The solve could not be read', error);
      [said, bad] = [error instanceof ReadError ? words.notHere : words.fault, true];
    }
    if (here.current) setNow(said ? { said, of: scramble && of === 'range' ? 'scramble' : of, bad } : null);
  };
  const scramble = typed.replace(/[’‘´`]/g, "'").replace(/\s+/g, ' ').trim();
  const plan = useMemo(() => (scramble ? planSetup(scramble, colourFrame(WHITE_GREEN)!) : null), [scramble]);
  const message = (of: 'range' | 'scramble') => now && 'said' in now && now.of === of
    && <p role="status" className={`text-xs leading-5 ${now.bad ? 'font-medium text-amber-800 dark:text-amber-200' : 'text-zinc-600 dark:text-zinc-300'}`}>{now.said}</p>;

  return (
    <div data-ui="VideoSolveOne" className="space-y-3">
      <div className="mx-auto w-full max-w-3xl space-y-3 wide:max-w-6xl">
        <div className="flex min-h-9 items-center gap-2">
          <button type="button" onClick={onBack} className={buttonClass('secondary', 'sm')}><ChevronIcon className="-ml-1 mr-0.5 size-3.5 rotate-180" />{words.list}</button>
          <h2 className="ml-1 text-sm font-semibold">{words.nth(number)}</h2>
          {!isConfirmed(item) && solve && <MarkChip>{words.unconfirmed}</MarkChip>}
        </div>
        <SettingsGroup>
          <div>
            <SettingRow label={words.rangeRow} detail={<span className="tabular-nums">{words.range(secondsText(range.from), secondsText(range.to))}</span>}>
              {solve && <button type="button" aria-expanded={editing} disabled={!!going} onClick={() => setEditing(!editing)} className={`${buttonClass('secondary', 'sm')} min-w-20`}>{editing ? words.close : words.edit}</button>}
            </SettingRow>
            {editing && (
              <div className="space-y-3 px-4 pb-4">
                <RangeEditor range={range} words={words} path={path} duration={info.duration} going={going?.going === 'range' ? going.part : null} busy={!!going}
                  onRead={(range) => void readAgain('range', range, true, scramble && plan ? scramble : undefined)} />
                {message('range')}
              </div>
            )}
          </div>
          {solve && (
            <SettingRow label={words.side}>
              <Segmented<CameraSide> label={words.side} mono value={choices.reduce((best, choice) => (Math.abs(Math.sin(((choice.direction - direction) * Math.PI) / 360)) < Math.abs(Math.sin(((best.direction - direction) * Math.PI) / 360)) ? choice : best)).side}
                options={choices.map(({ side }) => ({ value: side, label: side }))} onChange={(side) => onDirection(choices.find((choice) => choice.side === side)!.direction)} />
            </SettingRow>
          )}
          {solve && (
            <SettingRow stacked label={words.scramble} detail={words.scrambleHint}>
              {(id) => (
                <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (plan && !going) void readAgain('scramble', range, item.byHand, scramble); }}>
                  <div className="flex gap-2">
                    <input value={typed} onChange={(event) => { setTyped(event.target.value); setNow((was) => (was && 'said' in was ? null : was)); }} aria-labelledby={id} placeholder="R U R' U'" translate="no"
                      autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="go" className={`${INPUT} min-w-0 flex-1 font-mono`} />
                    <button type="submit" disabled={!plan || !!going} className={`${buttonClass('secondary', 'sm')} min-w-20`}>
                      {going?.going === 'scramble' ? <Percent part={going.part} /> : words.read}
                    </button>
                  </div>
                  {scramble && !plan ? <p className="text-xs leading-5 text-amber-800 dark:text-amber-200">{words.badScramble}</p> : message('scramble')}
                </form>
              )}
            </SettingRow>
          )}
        </SettingsGroup>
      </div>
      {record && <SolveResult key={`${range.from} ${range.to} ${direction} ${item.scramble}`} record={record} label={words.result} lead={<Lead item={item} words={words} />} actions={<CopyLink record={record} words={words} />} />}
    </div>
  );
}

/** At the result's top left: where in the video it is, and that it may be wrong. */
function Lead({ item, words }: { item: VideoItem; words: VideoSolveWords }) {
  return (
    <div className="flex min-h-7 items-center gap-1.5 pl-1 text-xs text-zinc-500 sm:pl-2 dark:text-zinc-400">
      <span className="tabular-nums">{words.range(secondsText(item.range.from), secondsText(item.range.to))}</span>
      {!isConfirmed(item) && <MarkChip>{words.unconfirmed}</MarkChip>}
    </div>
  );
}

const Percent = ({ part }: { part: number }) => (
  <span role="status" className="inline-flex items-center gap-1.5"><Loader className="size-3.5" /><span className="w-8 text-right font-mono text-xs tabular-nums">{Math.round(part * 100)}%</span></span>
);

/** The short link where one can be had, else the long one. */
function CopyLink({ record, words }: { record: SolveRecord; words: VideoSolveWords }) {
  const link = useMemo(() => solveLink(record, SITE), [record]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="flex flex-col items-center gap-2">
      <button type="button" data-ui="VideoSolveOne.copy" disabled={!link} className={`${buttonClass('primary', 'lg')} min-w-44`}
        onClick={() => void copyText(shortLink(link!).then((short) => short ?? link!)).then(() => setCopied(true), (error) => console.warn('Could not copy', error))}>
        {copied ? words.copied : words.copy}
      </button>
      {!link && <p className="text-xs text-zinc-500 dark:text-zinc-400">{words.noLink}</p>}
    </div>
  );
}

/** The shortest there is to read (s). */
const SHORTEST = 1;
const tenth = (time: number) => Math.round(time * 10) / 10;

/** The video itself, a line to go through it by, and where the solve starts and ends set to the place it is at. */
function RangeEditor({ range, words, path, duration, going, busy, onRead }: {
  range: Range; words: VideoSolveWords; path: string; duration: number;
  going: number | null; busy: boolean; onRead: (range: Range) => void;
}) {
  const [draft, setDraft] = useState({ from: tenth(range.from), to: Math.min(duration, tenth(range.to)) });
  const [at, setAt] = useState(draft.from);
  const video = useRef<HTMLVideoElement>(null), line = useRef<HTMLDivElement>(null), asked = useRef<number | null>(null);
  const latest = useRef(at);
  // A seek at a time: the next is asked for once the picture of the last is there.
  const show = (time: number) => {
    const element = video.current;
    if (!element) return;
    if (element.seeking) asked.current = time;
    else element.currentTime = time;
  };
  const go = (time: number) => {
    latest.current = Math.max(0, Math.min(duration, time));
    setAt(latest.current);
    show(latest.current);
  };
  useSeekGesture(line, { start: (share) => go(share * duration), move: (share) => go(share * duration), end: () => {}, cancel: () => {} });
  const step = (by: number) => <button key={by} type="button" onClick={() => go(tenth(latest.current + by))} className={`${buttonClass('secondary', 'sm')} w-12 px-0 font-mono tabular-nums`}>{by > 0 ? `+${by}` : `−${-by}`}</button>;
  const set = (end: 'from' | 'to') => setDraft((was) => ({ ...was, [end]: at }));
  const share = (time: number) => `${(time / duration) * 100}%`;
  const wrong = draft.to - draft.from < SHORTEST;
  return (
    <div data-ui="VideoSolveOne.range" className="space-y-3">
      <video ref={video} src={Capacitor.convertFileSrc(path)} muted playsInline preload="auto" onLoadedMetadata={() => show(latest.current)}
        onSeeked={() => {
          const next = asked.current;
          asked.current = null;
          if (next !== null) show(next);
        }}
        className="mx-auto h-[min(36dvh,20rem)] w-full rounded-lg bg-zinc-950 object-contain" />
      <div ref={line} role="slider" tabIndex={0} aria-label={words.at} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={at} aria-valuetext={words.seconds(secondsText(at))}
        onKeyDown={(event) => {
          const by = { ArrowRight: 0.1, ArrowUp: 0.1, ArrowLeft: -0.1, ArrowDown: -0.1, PageUp: 1, PageDown: -1 }[event.key];
          if (!by) return;
          event.preventDefault();
          go(tenth(latest.current + by));
        }}
        className="relative h-8 cursor-pointer touch-pan-y select-none rounded-md focus-visible:outline-2 focus-visible:outline-emerald-600">
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-zinc-200 dark:bg-zinc-700" />
        {!wrong && <span aria-hidden className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-emerald-600 dark:bg-emerald-500" style={{ left: share(draft.from), right: `calc(100% - ${share(draft.to)})` }} />}
        <span aria-hidden className="absolute top-1/2 size-5 -translate-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900" style={{ left: share(at) }} />
      </div>
      <div className="flex items-center justify-center gap-1.5">
        {step(-1)}{step(-0.1)}
        <span className="w-20 text-center font-mono text-sm font-medium tabular-nums">{words.seconds(secondsText(at))}</span>
        {step(0.1)}{step(1)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(['from', 'to'] as const).map((end) => (
          <button key={end} type="button" onClick={() => set(end)} className={`${buttonClass('secondary', 'lg')} h-auto flex-col gap-0.5 px-2 py-2`}>
            <span>{end === 'from' ? words.setFrom : words.setTo}</span>
            <span className="font-mono text-xs font-normal tabular-nums text-zinc-500 dark:text-zinc-400">{words.seconds(secondsText(draft[end]))}</span>
          </button>
        ))}
      </div>
      <button type="button" disabled={busy || wrong} onClick={() => onRead(draft)} className={`${buttonClass('primary', 'lg')} w-full`}>
        {going !== null ? <Percent part={going} /> : words.readRange}
      </button>
    </div>
  );
}
