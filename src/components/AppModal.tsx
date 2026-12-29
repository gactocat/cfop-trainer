'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/hooks/useT';
import type { HelpId } from '@/i18n/help';
import { openLayer } from '@/lib/back-stack';
import { InfoTip } from './InfoTip';
import { CloseIcon, iconButtonClass } from './ui';

/**
 * A dialog's or full-screen panel's title bar: the title, its (i) when
 * there is more to say about it, and close. `hidden` keeps its place while
 * it steps aside (the timer running).
 */
export function TitleBar({ title, titleId, lead, underline, info, onClose, hidden = false }: {
  title: string;
  titleId?: string;
  /** Before the title (a stage's colour mark). */
  lead?: ReactNode;
  /** Under the title, as wide as it (an F2L pair's slot colours, ColourUnderline). */
  underline?: ReactNode;
  info?: HelpId;
  onClose: () => void;
  hidden?: boolean;
}) {
  const { t } = useT();
  return (
    <div data-ui="TitleBar" className={`flex h-14 shrink-0 items-center justify-between gap-item border-b border-zinc-200 bg-white pl-surface pr-item dark:border-zinc-800 dark:bg-zinc-900 ${hidden ? 'invisible' : ''}`}>
      <h2 id={titleId} className="flex min-w-0 items-center gap-pair text-lead font-semibold">
        {lead}
        {underline ? (
          // The line sits outside the truncated text, which would clip it.
          <span className="relative min-w-0"><span className="block truncate">{title}</span>{underline}</span>
        ) : <span className="truncate">{title}</span>}
        {info && <InfoTip help={info} />}
      </h2>
      <button type="button" onClick={onClose} data-readonly-allowed data-dialog-close aria-label={t('common.close')} title={t('common.close')} className={iconButtonClass()}>
        <CloseIcon />
      </button>
    </div>
  );
}

// A dialog for something changed in place and closed (a practice's or a
// solve's settings, the smart cube, the account). It holds the page's
// timers and keys back while open (data-app-overlay). It hangs from the top,
// so rows that come and go (a cube connecting) move only what is below them.
//
// `inPage` keeps it out of the browser's top layer: shown with show(), not
// showModal(), over a backdrop of its own, with the rest of the page made
// inert by hand. Password managers (1Password, Bitwarden) draw their fill
// menu as an element of the page, which a modal dialog covers and makes
// inert, so a dialog with sign-in fields must not be modal.
export function AppModal({ title, lead, underline, info, wide = false, roomy = false, inPage = false, onClose, children }: {
  title: string;
  /** Beside and under the title, as TitleBar's. */
  lead?: ReactNode;
  underline?: ReactNode;
  info?: HelpId;
  /** As wide as a page's column (max-w-3xl), not a narrow dialog: a cube and its moves (a stage's fewest moves). */
  wide?: boolean;
  /** A little wider than a narrow one, on a screen with the room: two rows of six choices side by side (a label's colour and icon). */
  roomy?: boolean;
  /** Drawn in the page, not the top layer, so a password manager's menu shows over it. */
  inPage?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousOverflow = document.body.style.overflow;
    // In the page: the page's other parts as they are now are made inert
    // (what a password manager adds later stays usable), and Escape closes.
    const made: Element[] = [];
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault(); closeRef.current();
    };
    if (inPage) {
      element.show();
      const root = element.parentElement;
      for (const child of Array.from(document.body.children)) {
        if (child === root || child.hasAttribute('inert') || child.tagName === 'SCRIPT') continue;
        child.setAttribute('inert', ''); made.push(child);
      }
      document.addEventListener('keydown', escape);
    } else element.showModal();
    // Start on a field marked to take the first key (a name to type), or
    // else on close, as before the title had an (i) ahead of it.
    (element.querySelector<HTMLElement>('[data-dialog-focus]') ?? element.querySelector<HTMLElement>('[data-dialog-close]'))?.focus();
    document.body.style.overflow = 'hidden';
    const closed = openLayer({ close: () => closeRef.current() });
    return () => {
      closed();
      element.close();
      document.removeEventListener('keydown', escape);
      for (const child of made) child.removeAttribute('inert');
      document.body.style.overflow = previousOverflow;
    };
  }, [inPage]);

  const box = (
    <dialog data-ui="AppModal" ref={dialog} aria-modal="true" aria-labelledby={titleId} data-app-overlay
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className={`${inPage ? 'fixed inset-0 z-50 h-fit' : ''} mx-auto [:root[data-side-strip]_&]:translate-x-[calc((env(safe-area-inset-left)-env(safe-area-inset-right))/2)] mb-auto mt-[max(var(--spacing-area),env(safe-area-inset-top),8dvh)] max-h-[calc(92dvh-1rem-env(safe-area-inset-bottom))] w-[calc(100%-2rem-env(safe-area-inset-left)-env(safe-area-inset-right))] ${wide ? 'max-w-3xl' : roomy ? 'max-w-[33rem]' : 'max-w-md'} overflow-y-auto overscroll-contain rounded-surface border border-zinc-200 bg-zinc-50 p-0 text-body shadow-xl backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-950`}>
      <TitleBar title={title} titleId={titleId} lead={lead} underline={underline} info={info} onClose={onClose} />
      <div className="p-surface">{children}</div>
    </dialog>
  );
  return createPortal(inPage ? (
    <div>
      <div aria-hidden="true" className="fixed inset-0 z-50 bg-black/40" onClick={onClose} />
      {box}
    </div>
  ) : box, document.body);
}
