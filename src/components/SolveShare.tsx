'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { track } from '@/lib/analytics';
import { SITE } from '@/lib/share-image/payload';
import { sharePayload } from '@/lib/share-image/from-record';
import { fetchShareImage, shareImage, ShareImageError, sharesToSheet } from '@/lib/share-image/share';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { AppModal } from './AppModal';
import { buttonClass, Icon, iconButtonClass, Loader } from './ui';

// A solve's result as one image to share (X and the like), drawn by the
// server from what the result shows (lib/share-image), so it is the same
// image from every device: the logo and when it was solved, the cube as
// scrambled beside the time and its figures, the scramble and the stages
// with each stage's moves, the site at the foot.

const SHARE_ICON = (
  <Icon>
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" />
  </Icon>
);

/** How long a failure's note stays. */
const NOTE_MS = 4000;

/** The time as the post's text gives it: 12.345, 15.872+ with +2, DNF. */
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

const X_LOGO = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 fill-current">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

type Target = 'x' | 'image';

/**
 * Shares a solve's result as an image: an icon button that, pressed, asks
 * the server for the image (the loader in the icon's place meanwhile, so
 * nothing moves). On a computer it goes straight to the share sheet with a
 * short line (the time and the site's link), or is saved where there is
 * none (share-image/share.ts). Where sharing is a share sheet (the app, a
 * phone's or tablet's browser) a small dialog asks first: Post to X gives
 * the sheet the image with the time and the link as the post's text (no
 * app takes an image straight from a web page, X included, so the sheet
 * is the way in), Share image gives it the image alone. The image is asked
 * for as the dialog opens, so it is mostly there by the choice, and the
 * share runs from that tap (a browser shares only soon after one).
 * Offline, or when the image cannot be had, a short note shows under the
 * button for a moment, over what is below rather than moving it. The image
 * got is kept for the same solve and language, so pressing again shares it
 * at once.
 */
export function ShareButton({ record, from, size = 'md', className = '' }: { record: SolveRecord; from: 'result' | 'record'; size?: 'md' | 'sm'; className?: string }) {
  const { t, locale } = useT();
  // A solve timed by hand is shown held as the scramble orientation set for its kind, as on its result.
  const { frame } = useSolveSettings(record.event);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<Target | null>(null);
  const made = useRef<{ key: string; file: Promise<File> } | null>(null);
  /** The dialog is open, and the choice in it waiting for the image. */
  const asking = useRef(false);
  const waiting = useRef<Target | null>(null);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  /** The image for the solve as shown now: the one asked for already, or asked for now. */
  const image = (): Promise<File> => {
    // The image in the theme the app shows (<html data-theme>, the system's when that is the choice).
    const payload = sharePayload(record, frame, locale, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    const key = JSON.stringify(payload);
    if (made.current?.key === key) return made.current.file;
    const file = fetchShareImage(payload, fileName(record));
    const entry = { key, file };
    made.current = entry;
    setBusy(true);
    file.catch(() => { if (made.current === entry) made.current = null; }).finally(() => setBusy(false));
    return file;
  };

  const failed = (error: unknown) => {
    console.warn('The share image could not be made', error);
    setNote(error instanceof ShareImageError && error.reason === 'offline' ? 'solve.share.offline' : 'solve.share.failed');
  };

  const share = (file: File, target: Target | null) => {
    track('share_image', target ? { mode: record.event, from, target } : { mode: record.event, from });
    const text = target === 'image' ? undefined
      : target === 'x' ? `${shareTime(record)}\n${SITE}`
      : t('solve.share.text', { time: shareTime(record), url: SITE });
    void shareImage(file, text).catch((error) => console.warn('The share image could not be shared', error));
  };

  const close = () => {
    asking.current = false;
    waiting.current = null;
    setChosen(null);
    setChoosing(false);
  };

  const press = async () => {
    if (busy && !sharesToSheet()) return;
    setNote(null);
    if (sharesToSheet()) {
      if (navigator.onLine === false && !made.current) return failed(new ShareImageError('offline'));
      asking.current = true;
      setChoosing(true);
      image().catch((error) => {
        // Failed before a choice: the dialog gives way to the note.
        if (!asking.current || waiting.current) return;
        close();
        failed(error);
      });
      return;
    }
    let file: File;
    try {
      file = await image();
    } catch (error) {
      return failed(error);
    }
    share(file, null);
  };

  const choose = async (target: Target) => {
    if (waiting.current) return;
    waiting.current = target;
    setChosen(target);
    let file: File;
    try {
      file = await image();
    } catch (error) {
      if (waiting.current !== target) return;
      close();
      return failed(error);
    }
    if (waiting.current !== target) return;
    close();
    share(file, target);
  };

  const option = (target: Target, icon: ReactNode, label: MessageKey) => (
    <button type="button" data-ui={`SolveShare.${target}`} onClick={() => void choose(target)} aria-busy={chosen === target || undefined}
      className={`${buttonClass('secondary', 'lg')} w-full justify-start`}>
      <span className="inline-flex size-4 items-center justify-center">
        {chosen === target ? <Loader className="size-4 text-[#43bd89]" label={t(label)} /> : icon}
      </span>
      {t(label)}
    </button>
  );

  return (
    <span className="relative inline-flex">
      <button data-ui="SolveShare.button" type="button" onClick={() => void press()} aria-busy={busy || undefined}
        aria-label={t('solve.share')} title={t('solve.share')} className={`${iconButtonClass('ghost', false, size)} ${className}`}>
        {busy ? <Loader className="size-4 text-[#43bd89]" label={t('solve.share')} /> : SHARE_ICON}
      </button>
      <span role="status" data-ui="SolveShare.note"
        className={`pointer-events-none absolute top-full right-0 z-10 mt-1 w-max max-w-56 rounded-md bg-zinc-800 px-2 py-1 text-[11px] leading-4 text-white shadow-sm transition-opacity dark:bg-zinc-700 ${note ? 'opacity-100' : 'opacity-0'}`}>
        {note ? t(note) : ''}
      </span>
      {choosing && (
        <AppModal title={t('solve.share.title')} onClose={close}>
          <div data-ui="SolveShare.choice" className="flex flex-col gap-2">
            {option('x', X_LOGO, 'solve.share.x')}
            {option('image', SHARE_ICON, 'solve.share.image')}
          </div>
        </AppModal>
      )}
    </span>
  );
}
