'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { track } from '@/lib/analytics';
import type { PracticeResult } from '@/lib/practice-log';
import { attemptOf, resultSharePayload } from '@/lib/practice-share';
import { practiceLink } from '@/lib/practice-link';
import { SITE, type AnySharePayload } from '@/lib/share-image/payload';
import { sharePayload } from '@/lib/share-image/from-record';
import { shownSharePayload } from '@/lib/share-image/shown';
import { fetchShareImage, saveImage, shareImage, ShareImageError, sharesToSheet } from '@/lib/share-image/share';
import { isNativeApp } from '@/lib/native';
import { solveLink } from '@/lib/solve/solve-link';
import { measuredRecord } from '@/lib/solve/measured-record';
import { linkedAttempt, linkedSolve } from '@/lib/solve/shown-link';
import { shownSolve } from '@/lib/solve/shown-solve';
import { getShownScales, getShownScalesServer, subscribeShownScales } from '@/lib/shown-time';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatShareTime } from '@/lib/solve/solve-stats';
import type { CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { AppModal } from './AppModal';
import { buttonClass, Icon, iconButtonClass, Loader } from './ui';

/** The scales times are shown at: the link and the post follow them. */
const useShownScales = () => useSyncExternalStore(subscribeShownScales, getShownScales, getShownScalesServer);

// A solve's result to share: as one image (X and the like), drawn by the
// server from what the result shows (lib/share-image), so it is the same
// image from every device: the logo and when it was solved, the cube as
// scrambled beside the time and its figures, the scramble and the stages
// with each stage's moves, the site at the foot; or as a link to a page
// that shows the solve itself (lib/solve/solve-link.ts).

const SHARE_ICON = (
  <Icon>
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" />
  </Icon>
);
const SAVE_ICON = <Icon><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></Icon>;
const LINK_ICON = (
  <Icon>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Icon>
);
const CHECK_ICON = <Icon className="size-4 text-[#43bd89]"><path d="M20 6 9 17l-5-5" /></Icon>;

/** How long a failure's note stays, and a copied link's check. */
const NOTE_MS = 4000;
const COPIED_MS = 1500;

/** The image's file name, from when the solve was recorded: cfop-trainer-20261130-2114.png. */
function fileName(recordedAt: string | number): string {
  const at = new Date(recordedAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return `cfop-trainer-${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}.png`;
}

const X_LOGO = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 fill-current">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

type Target = 'x' | 'image' | 'link';

/** Where a link points: to the website from the app, else to where the page is (cfop.app, or a preview). */
const linkOrigin = () => (isNativeApp() ? SITE : window.location.origin);

/** X's post, with `text` in it: X's app where it is installed (x.com claims the path), else the site. */
const xPostUrl = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`;

/**
 * The link's card image (the /s page's og:image), asked for once so the CDN
 * has it when X reads the card. Kept alive, as a request cut off (the page
 * left for X) is not cached.
 */
function warmCard(link: string) {
  const url = new URL(link);
  void fetch(`${url.origin}/api/solve-card${url.search}`, { mode: 'no-cors', keepalive: true }).catch(() => {});
}

/**
 * Shares a solve's result: an icon button that opens a small dialog of
 * three. Post to X, on every device, is a link to X's post with the time
 * and the solve's link as its text, opened from the tap itself (no wait
 * for the image, no share sheet): X's app where it is installed, else
 * x.com in a new tab (the app: Safari); the link's card shows the image.
 * Where sharing is a share sheet (the app, a phone's or tablet's browser),
 * Share image gives it the image; on a computer, Save image saves it. Copy
 * link, on both, copies the solve's link (its icon a check for a moment,
 * so nothing moves). The image is asked of the server as the dialog opens
 * where it goes to a sheet, so it is mostly there by the choice, and the
 * share runs from that tap (a browser shares only soon after one); on a
 * computer when Save is chosen. The link's card is asked for as the dialog
 * opens too. Offline, or when the image cannot be had, a short note shows
 * under the button for a moment, over what is below rather than moving it.
 * The image got is kept for the same solve and language, so it is shared
 * again at once.
 */
export function ShareButton({ record, from, size = 'md', className = '' }: { record: SolveRecord; from: 'result' | 'record'; size?: 'md' | 'sm' | 'icon'; className?: string }) {
  // A solve timed by hand is shown held as the scramble orientation set for its kind, as on its result.
  const { frame } = useSolveSettings(record.event);
  // The image, the link and the post as the screen shows them (developer mode can scale them, shown-link.ts).
  const measured = measuredRecord(record);
  const linked = linkedSolve(measured, useShownScales());
  return (
    <ShareDialogButton size={size} className={className} subject={{
      link: () => solveLink(linked, linkOrigin()),
      payload: (locale, theme) => sharePayload(shownSolve(measured), frame, locale, theme),
      fileName: fileName(record.recordedAt),
      time: formatShareTime(linked),
      track: (target) => track('share_image', { mode: record.event, from, target }),
    }} />
  );
}

/** A practice attempt's Share: the same dialog, its link and image the attempt's (practice-share.ts). */
export function PracticeShareButton({ result, practice, holding, from, size = 'md', className = '' }: {
  result: PracticeResult;
  practice: TrainerPractice;
  holding: CubeHolding;
  from: 'result' | 'session' | 'record';
  size?: 'md' | 'sm' | 'icon';
  className?: string;
}) {
  // The link and the post as the screen shows the attempt (developer mode can scale it, shown-link.ts).
  const attempt = linkedAttempt(attemptOf(result, practice), useShownScales());
  return (
    <ShareDialogButton size={size} className={className} subject={{
      link: () => practiceLink(attempt, linkOrigin()),
      payload: (locale, theme) => resultSharePayload(result, practice, holding, locale, theme),
      fileName: fileName(result.at),
      time: formatShareTime({ ms: attempt.ms }),
      track: (target) => track('share_image', { kind: 'practice', practice, from, target }),
    }} />
  );
}

/** What a Share dialog shares: the link, the image's payload (null when it cannot be drawn), its file's name, the post's time. */
interface ShareSubject {
  link: () => string | null;
  payload: (locale: ReturnType<typeof useT>['locale'], theme: 'light' | 'dark') => AnySharePayload | null;
  fileName: string;
  time: string;
  track: (target: Target) => void;
}

function ShareDialogButton({ subject, size, className }: { subject: ShareSubject; size: 'md' | 'sm' | 'icon'; className: string }) {
  const { t, locale } = useT();
  const [note, setNote] = useState<MessageKey | null>(null);
  /** The dialog, open: whether it shares to a sheet, and the solve's link (null when it has none). */
  const [choosing, setChoosing] = useState<{ sheet: boolean; link: string | null } | null>(null);
  const [chosen, setChosen] = useState<Target | null>(null);
  const [copied, setCopied] = useState(false);
  const made = useRef<{ key: string; file: Promise<File> } | null>(null);
  /** The choice waiting for the image. */
  const waiting = useRef<Target | null>(null);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  /** The image for the solve as shown now: the one asked for already, or asked for now. */
  const image = (): Promise<File> => {
    // The image in the theme the app shows (<html data-theme>, the system's when that is the choice).
    const measured = subject.payload(locale, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    // Drawn with the times as the screen shows them (developer mode can scale them), as the link and the post are.
    const payload = measured && shownSharePayload(measured);
    if (!payload) return Promise.reject(new ShareImageError('failed'));
    const key = JSON.stringify(payload);
    if (made.current?.key === key) return made.current.file;
    const file = fetchShareImage(payload, subject.fileName);
    const entry = { key, file };
    made.current = entry;
    file.catch(() => { if (made.current === entry) made.current = null; });
    return file;
  };

  const failed = (error: unknown, what = 'The share image could not be made') => {
    console.warn(what, error);
    setNote(error instanceof ShareImageError ? (error.reason === 'offline' ? 'solve.share.offline' : 'solve.share.failed') : 'solve.share.copyFailed');
  };

  /** The post's text: the time, and the solve's link (the site's where it has none). */
  const postText = (link: string | null) => `${subject.time}\n${link ?? SITE}`;

  const close = () => {
    waiting.current = null;
    setChosen(null);
    setCopied(false);
    setChoosing(null);
  };

  const press = () => {
    setNote(null);
    const sheet = sharesToSheet();
    const link = subject.link();
    setChoosing({ sheet, link });
    if (link && navigator.onLine !== false) warmCard(link);
    // Asked for now where the share must follow the tap closely; a failure shows when it is chosen.
    if (sheet && navigator.onLine !== false) image().catch(() => {});
  };

  const copy = (link: string) => {
    subject.track('link');
    navigator.clipboard.writeText(link).then(() => setCopied(true), (error) => {
      close();
      failed(error, 'The link could not be copied');
    });
  };

  /** Post to X: the link opens X as the tap's own navigation; the dialog closes after it has gone. */
  const post = () => {
    subject.track('x');
    setTimeout(close);
  };

  const choose = async (target: Exclude<Target, 'x'>) => {
    if (!choosing || waiting.current) return;
    const { sheet } = choosing;
    if (target === 'link') return choosing.link && copy(choosing.link);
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
    subject.track(target);
    if (!sheet) return saveImage(file);
    void shareImage(file).catch((error) => console.warn('The share image could not be shared', error));
  };

  const option = (target: Exclude<Target, 'x'>, icon: ReactNode, label: MessageKey) => (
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
      {/* Named as well as drawn, and framed as a button: the one way out of the screen with the solve. */}
      {size === 'icon' ? (
        <button data-ui="SolveShare.button" type="button" onClick={press} aria-label={t('solve.share')} title={t('solve.share')}
          className={`${iconButtonClass('outline')} ${className}`}>
          {SHARE_ICON}
        </button>
      ) : (
        <button data-ui="SolveShare.button" type="button" onClick={press} className={`${buttonClass('secondary', size)} ${className}`}>
          {SHARE_ICON}
          {t('solve.share')}
        </button>
      )}
      {/* Down the side strip, beside the button towards the page. */}
      <span role="status" data-ui="SolveShare.note"
        className={`pointer-events-none absolute ${size === 'icon' ? 'top-0 [:root[data-side-strip=right]_&]:right-full [:root[data-side-strip=right]_&]:mr-2 [:root[data-side-strip=left]_&]:left-full [:root[data-side-strip=left]_&]:ml-2' : 'top-full right-0 mt-1'} z-10 w-max max-w-56 rounded-md bg-zinc-800 px-2 py-1 text-[11px] leading-4 text-white shadow-sm transition-opacity dark:bg-zinc-700 ${note ? 'opacity-100' : 'opacity-0'}`}>
        {note ? t(note) : ''}
      </span>
      {choosing && (
        <AppModal title={t('solve.share.title')} onClose={close}>
          <div data-ui="SolveShare.choice" className="flex flex-col gap-2">
            {/* A link, not a button: a tap on one is what hands x.com to X's app (a universal / app link). */}
            <a data-ui="SolveShare.x" href={xPostUrl(postText(choosing.link))} target="_blank" rel="noopener noreferrer" onClick={post}
              className={`${buttonClass('secondary', 'lg')} w-full justify-start`}>
              <span className="inline-flex size-4 items-center justify-center">{X_LOGO}</span>
              {t('solve.share.x')}
            </a>
            {choosing.sheet ? option('image', SHARE_ICON, 'solve.share.image') : option('image', SAVE_ICON, 'solve.share.save')}
            {choosing.link && option('link', copied ? CHECK_ICON : LINK_ICON, 'solve.share.link')}
            <span role="status" className="sr-only">{copied ? t('solve.share.copied') : ''}</span>
          </div>
        </AppModal>
      )}
    </span>
  );
}
