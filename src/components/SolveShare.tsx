'use client';

import { useEffect, useRef, useState } from 'react';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { track } from '@/lib/analytics';
import { SITE } from '@/lib/share-image/payload';
import { sharePayload } from '@/lib/share-image/from-record';
import { fetchShareImage, shareImage, ShareImageError } from '@/lib/share-image/share';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { Icon, iconButtonClass, Loader } from './ui';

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

/**
 * Shares a solve's result as an image: an icon button that, pressed, asks
 * the server for the image (the loader in the icon's place meanwhile, so
 * nothing moves) and hands it to the share sheet with a short line for the
 * post (the time and the site's link), or saves it where there is none
 * (share-image/share.ts). Offline, or when the image cannot be had, a short
 * note shows under the button for a moment, over what is below rather than
 * moving it. The image got is kept for the same solve and language, so
 * pressing again shares it at once.
 */
export function ShareButton({ record, from, size = 'md', className = '' }: { record: SolveRecord; from: 'result' | 'record'; size?: 'md' | 'sm'; className?: string }) {
  const { t, locale } = useT();
  // A solve timed by hand is shown held as the scramble orientation set for its kind, as on its result.
  const { frame } = useSolveSettings(record.event);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(null);
  const made = useRef<{ key: string; file: File } | null>(null);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const press = async () => {
    if (busy) return;
    setNote(null);
    // The image in the theme the app shows (<html data-theme>, the system's when that is the choice).
    const payload = sharePayload(record, frame, locale, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    const key = JSON.stringify(payload);
    let file = made.current?.key === key ? made.current.file : null;
    if (!file) {
      setBusy(true);
      try {
        file = await fetchShareImage(payload, fileName(record));
        made.current = { key, file };
      } catch (error) {
        console.warn('The share image could not be made', error);
        setNote(error instanceof ShareImageError && error.reason === 'offline' ? 'solve.share.offline' : 'solve.share.failed');
        return;
      } finally {
        setBusy(false);
      }
    }
    track('share_image', { mode: record.event, from });
    await shareImage(file, t('solve.share.text', { time: shareTime(record), url: SITE })).catch((error) => console.warn('The share image could not be shared', error));
  };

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
    </span>
  );
}
