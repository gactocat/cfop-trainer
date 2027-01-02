'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { track } from '@/lib/analytics';
import type { PracticeResult } from '@/lib/practice-log';
import { attemptOf, resultSharePayload } from '@/lib/practice-share';
import { practiceLink } from '@/lib/practice-link';
import { copyText, knownShortLink, shortLink } from '@/lib/share-link/short-link';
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
import { oldButtonClass, TrialSwitch, useTrial } from './Trial';
import { buttonClass, GROUP_ROW, Icon, Loader, SettingsGroup } from './ui';

/** The trial's: the ways one over another as on main, or the rows of a card. */
function Ways({ children }: { children: ReactNode }) {
  return useTrial().all === 'old' ? <div data-ui="SolveShare.choice" className="flex flex-col gap-item">{children}</div>
    : <SettingsGroup ui="SolveShare.choice" className="overflow-hidden">{children}</SettingsGroup>;
}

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
/** The longest Copy link waits for the short link, and how long before the wait shows. */
const SHORT_WAIT_MS = 1000;
const SHOW_WAIT_MS = 300;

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
 * so nothing moves). A long link is asked for a short one as the dialog
 * opens (lib/share-link): Post to X and Copy link give the long one until it
 * is there, Copy link after waiting a second for it at most, and for good
 * where it cannot be had. The image is asked of the server as the dialog opens
 * where it goes to a sheet, so it is mostly there by the choice, and the
 * share runs from that tap (a browser shares only soon after one); on a
 * computer when Save is chosen. The link's card is asked for as the dialog
 * opens too. Offline, or when the image cannot be had, a short note shows
 * under the button for a moment, over what is below rather than moving it.
 * The image got is kept for the same solve and language, so it is shared
 * again at once.
 */
export function ShareButton({ record, from, className = '', pb = null }: {
  record: SolveRecord;
  from: 'result' | 'record';
  className?: string;
  /** A personal best's words (the result's), on the image and in the post. */
  pb?: string | null;
}) {
  // A solve timed by hand is shown held as the scramble orientation set for its kind, as on its result.
  const { frame } = useSolveSettings(record.event);
  // The image, the link and the post as the screen shows them (developer mode can scale them, shown-link.ts).
  const measured = measuredRecord(record);
  const linked = linkedSolve(measured, useShownScales());
  return (
    <ShareDialogButton className={className} subject={{
      link: () => solveLink(linked, linkOrigin()),
      payload: (locale, theme) => ({ ...sharePayload(shownSolve(measured), frame, locale, theme), ...(pb ? { pb } : {}) }),
      fileName: fileName(record.recordedAt),
      time: formatShareTime(linked),
      pb,
      track: (target, short) => track('share_image', { mode: record.event, from, target, ...(short !== undefined ? { short_link: short } : {}) }),
    }} />
  );
}

/** A practice attempt's Share: the same dialog, its link and image the attempt's (practice-share.ts). */
export function PracticeShareButton({ result, practice, holding, from, className = '', pb = null }: {
  result: PracticeResult;
  /** A personal best's words (the result's), on the image and in the post. */
  pb?: string | null;
  practice: TrainerPractice;
  holding: CubeHolding;
  from: 'result' | 'session' | 'record';
  className?: string;
}) {
  // The link and the post as the screen shows the attempt (developer mode can scale it, shown-link.ts).
  const attempt = linkedAttempt(attemptOf(result, practice), useShownScales());
  return (
    <ShareDialogButton className={className} subject={{
      link: () => practiceLink(attempt, linkOrigin()),
      payload: (locale, theme) => {
        const payload = resultSharePayload(result, practice, holding, locale, theme);
        return payload && pb ? { ...payload, pb } : payload;
      },
      fileName: fileName(result.at),
      time: formatShareTime({ ms: attempt.ms }),
      pb,
      track: (target, short) => track('share_image', { kind: 'practice', practice, from, target, ...(short !== undefined ? { short_link: short } : {}) }),
    }} />
  );
}

/** What a Share dialog shares: the link, the image's payload (null when it cannot be drawn), its file's name, the post's time. */
interface ShareSubject {
  link: () => string | null;
  payload: (locale: ReturnType<typeof useT>['locale'], theme: 'light' | 'dark') => AnySharePayload | null;
  fileName: string;
  time: string;
  /** A personal best's words, after the time in the post. */
  pb?: string | null;
  /** `short`: whether the link given is a short one; none for the image. */
  track: (target: Target, short?: boolean) => void;
}

function ShareDialogButton({ subject, className }: { subject: ShareSubject; className: string }) {
  const { t, locale } = useT();
  const [note, setNote] = useState<MessageKey | null>(null);
  /** The dialog, open: whether it shares to a sheet, the solve's link (null when it has none) and its short one once there. */
  const [choosing, setChoosing] = useState<{ sheet: boolean; link: string | null; short: string | null } | null>(null);
  const [chosen, setChosen] = useState<Target | null>(null);
  const [copied, setCopied] = useState(false);
  const made = useRef<{ key: string; file: Promise<File> } | null>(null);
  /** The choice waiting for the image, or for the short link. */
  const waiting = useRef<Target | null>(null);
  /** The short link's answer while it is on its way; null once it is in, or where none was asked for. */
  const shortening = useRef<Promise<string | null> | null>(null);
  /** The dialog open now, counted, so an answer for an earlier one is let go. */
  const opened = useRef(0);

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

  /** The post's text: the time (with a PB's words), and the solve's link (the site's where it has none). */
  const postText = (link: string | null) => `${subject.time}${subject.pb ? ` · ${subject.pb}` : ''}\n${link ?? SITE}`;

  const close = () => {
    opened.current++;
    waiting.current = null;
    setChosen(null);
    setCopied(false);
    setChoosing(null);
  };

  const press = () => {
    setNote(null);
    const sheet = sharesToSheet();
    const link = subject.link();
    setChoosing({ sheet, link, short: link && knownShortLink(link) });
    if (link && navigator.onLine !== false) warmCard(link);
    const dialog = ++opened.current;
    const answer = link ? shortLink(link) : null;
    shortening.current = answer;
    void answer?.then((short) => {
      if (opened.current !== dialog) return;
      shortening.current = null;
      if (short) setChoosing((now) => now && { ...now, short });
    });
    // Asked for now where the share must follow the tap closely; a failure shows when it is chosen.
    if (sheet && navigator.onLine !== false) image().catch(() => {});
  };

  /** Copies the short link, waiting for it a moment where it is still on its way, else the long one. */
  const copy = async (link: string, known: string | null) => {
    const dialog = opened.current;
    const pending = shortening.current;
    waiting.current = 'link';
    const showWait = setTimeout(() => setChosen('link'), SHOW_WAIT_MS);
    try {
      let short = known;
      if (known || !pending) await navigator.clipboard.writeText(known ?? link);
      else {
        const late = new Promise<null>((resolve) => { setTimeout(() => resolve(null), SHORT_WAIT_MS); });
        const answer = Promise.race([pending, late]);
        await copyText(answer.then((got) => got ?? link));
        short = await answer;
      }
      subject.track('link', short !== null);
      if (opened.current === dialog) setCopied(true);
    } catch (error) {
      if (opened.current === dialog) close();
      failed(error, 'The link could not be copied');
    } finally {
      clearTimeout(showWait);
      if (opened.current === dialog) {
        waiting.current = null;
        setChosen(null);
      }
    }
  };

  /** Post to X: the link opens X as the tap's own navigation; the dialog closes after it has gone. */
  const post = () => {
    subject.track('x', !!choosing?.short);
    setTimeout(close);
  };

  const choose = async (target: Exclude<Target, 'x'>) => {
    if (!choosing || waiting.current) return;
    const { sheet } = choosing;
    if (target === 'link') return choosing.link ? copy(choosing.link, choosing.short) : undefined;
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

  // The trial's old shape: three buttons, each as wide as the dialog.
  const old = useTrial().all === 'old';
  const way = old ? `${oldButtonClass('secondary')} justify-start` : GROUP_ROW;
  const mark = `inline-flex size-4 shrink-0 items-center justify-center ${old ? '' : 'text-faint'}`;
  const option = (target: Exclude<Target, 'x'>, icon: ReactNode, label: MessageKey) => (
    <button type="button" data-ui={`SolveShare.${target}`} onClick={() => void choose(target)} aria-busy={chosen === target || undefined}
      className={way}>
      <span className={mark}>
        {chosen === target ? <Loader className="size-4 text-[#43bd89]" label={t(label)} /> : icon}
      </span>
      <span className="min-w-0 text-read font-medium">{t(label)}</span>
    </button>
  );

  return (
    <span className="relative inline-flex">
      {/* Named as well as drawn, and framed as a button: the one way out of the screen with the solve. */}
      <button data-ui="SolveShare.button" type="button" onClick={press} className={`${buttonClass('secondary')} ${className}`}>
        {SHARE_ICON}
        {t('solve.share')}
      </button>
      <span role="status" data-ui="SolveShare.note"
        className={`pointer-events-none absolute top-full right-0 z-10 mt-pair w-max max-w-56 rounded-control bg-zinc-800 px-item py-pair text-note leading-4 text-white shadow-sm transition-opacity dark:bg-zinc-700 ${note ? 'opacity-100' : 'opacity-0'}`}>
        {note ? t(note) : ''}
      </span>
      {choosing && (
        <AppModal title={t('solve.share.title')} onClose={close}>
          <TrialSwitch of="share" className="mb-area" />
          <Ways>
            {/* A link, not a button: a tap on one is what hands x.com to X's app (a universal / app link). */}
            <a data-ui="SolveShare.x" href={xPostUrl(postText(choosing.short ?? choosing.link))} target="_blank" rel="noopener noreferrer" onClick={post}
              className={way}>
              <span className={mark}>{X_LOGO}</span>
              <span className="min-w-0 text-read font-medium">{t('solve.share.x')}</span>
            </a>
            {choosing.sheet ? option('image', SHARE_ICON, 'solve.share.image') : option('image', SAVE_ICON, 'solve.share.save')}
            {choosing.link && option('link', copied ? CHECK_ICON : LINK_ICON, 'solve.share.link')}
          </Ways>
          <span role="status" className="sr-only">{copied ? t('solve.share.copied') : ''}</span>
        </AppModal>
      )}
    </span>
  );
}
