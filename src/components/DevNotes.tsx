'use client';

import { useRouter } from '@/hooks/useAppNavigation';
import { useEffect, useRef, useState } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import { listDevNotePeople, listDevNoteReplies, listDevNotes, loadDevNoteScreenshot, NOTES_PAGE, setDevNoteStatus, type DevNote, type NoteStatus } from '@/lib/dev-mode/dev-notes';
import type { DevNoteReply } from '@/lib/dev-mode/note-replies';
import { partName } from '@/lib/dev-mode/note-target';
import { buttonClass, CARD, Icon, LoaderArea, Segmented } from './ui';

// The notes developers wrote in developer mode (/dev-notes), every
// developer's (each with its writer's short name) once the shared notes'
// migration is applied: the open ones or those done, newest first, each with
// what it points at, its screenshot,
// the replies saying what was done about it (scripts/reply-dev-note.mjs),
// and a button to mark it done or open it again. Anyone else is sent to the
// top page.

const ReplyIcon = () => <Icon className="size-3.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z" /></Icon>;

/** The replies under a note, oldest first, as a conversation reads: who, when, what. */
function NoteReplies({ replies }: { replies: readonly DevNoteReply[] }) {
  const { t, intl } = useT();
  const format = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <ul aria-label={t('devNotes.replies')} data-ui="DevNotes.replies" className="mt-3 space-y-2.5 border-l-2 border-zinc-200 pl-3 dark:border-zinc-700">
      {replies.map((reply) => (
        <li key={reply.id} data-ui="DevNotes.reply">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">{reply.author}</span> · {format.format(new Date(reply.created_at))}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-zinc-700 dark:text-zinc-300">{reply.body}</p>
        </li>
      ))}
    </ul>
  );
}

/** A note's screenshot, loaded once its place scrolls near; a tap shows it at full size. */
function NoteShot({ id }: { id: string }) {
  const { t } = useT();
  const place = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    const element = place.current;
    if (!element) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      loadDevNoteScreenshot(id).then((value) => { if (live) setSrc(value); }, () => {});
    }, { rootMargin: '300px' });
    observer.observe(element);
    return () => { live = false; observer.disconnect(); };
  }, [id]);
  return (
    // Its height is kept until the image comes, which is then as tall as it is (at most the same).
    <div ref={place} className={`mt-2 ${src ? '' : 'h-32'}`}>
      {src && (
        <button type="button" onClick={() => setLarge(!large)} aria-expanded={large} className="press-dim block max-w-full focus-visible:outline-2 focus-visible:outline-emerald-600">
          {/* A data URL from the database; there is nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={t('devNotes.screenshot')}
            className={`h-auto w-auto max-w-full rounded-md border border-zinc-200 dark:border-zinc-800 ${large ? '' : 'max-h-32'}`} />
        </button>
      )}
    </div>
  );
}

function NoteRow({ note, replies, people, status, onMoved }: {
  note: DevNote;
  replies: readonly DevNoteReply[];
  /** Short names by user id; empty before the shared notes' migration. */
  people: Readonly<Record<string, string>>;
  status: NoteStatus;
  onMoved: (status: NoteStatus) => void;
}) {
  const { t, tn, intl } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const format = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' });
  const when = format.format(new Date(note.created_at));
  const writer = people[note.user_id];
  const resolver = note.resolved_by ? people[note.resolved_by] : undefined;
  const { target, viewport } = note;
  const part = partName(target);
  const next: NoteStatus = status === 'open' ? 'done' : 'open';
  const change = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await setDevNoteStatus(note.id, next);
      onMoved(next);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <li data-ui="DevNotes.note" className={`${CARD} px-4 py-3`}>
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{note.comment}</p>
        {replies.length > 0 && (
          <span title={tn('devNotes.replyCount', replies.length)} aria-label={tn('devNotes.replyCount', replies.length)}
            className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-emerald-700 dark:text-emerald-300">
            <ReplyIcon />{replies.length}
          </span>
        )}
      </div>
      <p className="mt-1 truncate text-xs text-zinc-500 dark:text-zinc-400">
        {writer ? <><span data-ui="DevNotes.writer" className="font-medium text-zinc-700 dark:text-zinc-300">{writer}</span> · </> : null}
        {when} · <span className="font-mono">{note.page}</span>{part ? <> · <span className="font-mono">{part}</span></> : null}
      </p>
      <p className="truncate font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
        {note.platform} · {viewport.width}×{viewport.height} · {note.theme} · {note.locale} · {note.app_version.slice(0, 7)}
      </p>
      {note.has_screenshot && <NoteShot id={note.id} />}
      {replies.length > 0 && <NoteReplies replies={replies} />}
      <div className="mt-2 flex items-center justify-end gap-2">
        <span role="status" className={`mr-auto min-w-0 truncate text-xs ${failed ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
          {failed ? t('devNotes.changeFailed')
            : status === 'done' && note.status === 'done' && note.resolved_at
              ? (resolver ? t('devNotes.doneBy', { name: resolver, when: format.format(new Date(note.resolved_at)) })
                : t('devNotes.doneAt', { when: format.format(new Date(note.resolved_at)) }))
              : ''}
        </span>
        <button type="button" disabled={busy} onClick={() => void change()} className={buttonClass(status === 'open' ? 'ghostAccent' : 'ghost', 'sm')}>
          {t(status === 'open' ? 'devNotes.markDone' : 'devNotes.reopen')}
        </button>
      </div>
    </li>
  );
}

export function DevNotes() {
  const { t } = useT();
  const router = useRouter();
  const { userId } = usePersistence();
  const { developer, known } = useDevMode();
  const [status, setStatus] = useState<NoteStatus>('open');
  const [attempt, setAttempt] = useState(0);
  // Notes marked done or opened again here, which leave the list they were in.
  const [moved, setMoved] = useState<Readonly<Record<string, NoteStatus>>>({});
  const key = `${userId}:${status}:${attempt}`;
  const [result, setResult] = useState<{
    key: string;
    notes: DevNote[] | null;
    replies: Record<string, DevNoteReply[]>;
    people: Record<string, string>;
  } | null>(null);

  useEffect(() => {
    if (known && !developer) router.replace('/');
  }, [known, developer, router]);

  useEffect(() => {
    if (!developer) return;
    let live = true;
    listDevNotes(status).then(
      async (notes) => {
        // Replies that cannot be loaded leave the notes as they are; the console says why.
        // So are names that cannot be loaded.
        const [replies, people] = await Promise.all([
          listDevNoteReplies(notes.map((note) => note.id)).catch((error: unknown) => {
            console.warn('Developer note replies were not loaded', error);
            return {};
          }),
          listDevNotePeople().catch((error: unknown) => {
            console.warn('Developer note writers were not loaded', error);
            return {};
          }),
        ]);
        if (live) setResult({ key, notes, replies, people });
      },
      () => { if (live) setResult({ key, notes: null, replies: {}, people: {} }); },
    );
    return () => { live = false; };
  }, [developer, status, key]);

  if (!developer) return null;
  const loaded = result?.key === key ? result : null;
  const notes = loaded?.notes?.filter((note) => (moved[note.id] ?? note.status) === status) ?? [];
  return (
    <div data-ui="DevNotes" className="mx-auto w-full max-w-2xl space-y-3">
      <Segmented label={t('devNotes.show')} value={status} onChange={setStatus}
        options={[{ value: 'open', label: t('devNotes.open') }, { value: 'done', label: t('devNotes.done') }]} />
      {!loaded ? (
        <LoaderArea page loader="size-6 text-[#43bd89]" delayed />
      ) : loaded.notes === null ? (
        <div role="alert">
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('devNotes.loadFailed')}</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)} className={`${buttonClass('secondary', 'sm')} mt-2`}>{t('devNotes.retry')}</button>
        </div>
      ) : notes.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('devNotes.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((note) => (
            <NoteRow key={note.id} note={note} replies={loaded.replies[note.id] ?? []} people={loaded.people} status={status}
              onMoved={(next) => setMoved((current) => ({ ...current, [note.id]: next }))} />
          ))}
        </ul>
      )}
      {loaded?.notes?.length === NOTES_PAGE && <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('devNotes.more', { count: NOTES_PAGE })}</p>}
    </div>
  );
}
