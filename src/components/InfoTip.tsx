'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/hooks/useT';
import type { HelpId } from '@/i18n/help';
import { HELP_BUBBLE, HelpBody, helpText } from './HelpText';
import { TOUCH_TARGET } from './ui';

const GAP = 6;
const MARGIN = 8;

// Puts the bubble below the icon (above it when it does not fit below),
// centred on it and kept inside the window. Written to the element before
// it is painted, so it never shows in the wrong place.
function place(bubble: HTMLElement, button: HTMLElement) {
  const icon = button.getBoundingClientRect();
  const { width, height } = bubble.getBoundingClientRect();
  const viewport = window.visualViewport;
  const right = (viewport?.width ?? window.innerWidth) + (viewport?.offsetLeft ?? 0);
  const bottom = (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0);
  const left = Math.min(Math.max(icon.left + icon.width / 2 - width / 2, MARGIN), right - width - MARGIN);
  const below = icon.bottom + GAP + height <= bottom - MARGIN || icon.top - GAP - height < MARGIN;
  bubble.style.left = `${Math.max(MARGIN, left)}px`;
  bubble.style.top = `${below ? icon.bottom + GAP : icon.top - GAP - height}px`;
  bubble.style.visibility = 'visible';
}

/**
 * The (i) beside a name, with its help text (i18n/help.ts) in a bubble.
 * A mouse previews it on hover and a click keeps it open; a tap opens it.
 * It closes on a tap outside, Escape, scrolling or resizing. The bubble is
 * fixed to the window, in the open dialog's top layer when there is one,
 * else in the body (out of any header or panel that would clip it), so
 * nothing around the icon moves.
 */
export function InfoTip({ help, params, className = '' }: {
  help: HelpId;
  params?: Record<string, string | number>;
  className?: string;
}) {
  const { t } = useT();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  // How it was opened, and where its bubble goes.
  const [open, setOpen] = useState<{ by: 'hover' | 'pin'; host: HTMLElement } | null>(null);
  const hide = useCallback(() => setOpen(null), []);
  const show = (by: 'hover' | 'pin') => {
    const host = button.current?.closest('dialog') ?? document.body;
    setOpen({ by, host });
  };

  useLayoutEffect(() => {
    if (open && bubble.current && button.current) place(bubble.current, button.current);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element;
      if (button.current?.contains(target) || bubble.current?.contains(target)) return;
      hide();
      // A tap that closes an open bubble does only that: it does not also
      // press what is under it (a solve's screen would start its
      // inspection, a card would open). Another (i) still opens at once.
      if (open.by !== 'pin' || target.closest?.('[data-ui="InfoTip"]')) return;
      event.stopPropagation();
      const swallow = (next: Event) => { next.stopPropagation(); if (next.type === 'click') next.preventDefault(); };
      for (const type of ['pointerup', 'click'] as const) document.addEventListener(type, swallow, { capture: true, once: true });
      // A drag or a scroll ends with no click: stop waiting for one.
      setTimeout(() => { for (const type of ['pointerup', 'click'] as const) document.removeEventListener(type, swallow, true); }, 700);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Close only the bubble, not the dialog around it.
      event.preventDefault();
      event.stopPropagation();
      hide();
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [open, hide]);

  return (
    <span data-ui="InfoTip" data-help={help} className={`inline-flex align-middle ${className}`}>
      <button ref={button} type="button" data-readonly-allowed
        aria-label={t('common.moreInfo')} aria-expanded={!!open}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse' && !open) show('hover'); }}
        onPointerLeave={(event) => { if (event.pointerType === 'mouse' && open?.by === 'hover') hide(); }}
        onClick={() => { if (open?.by === 'pin') hide(); else show('pin'); }}
        className={`${TOUCH_TARGET} -m-1.5 inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-full text-zinc-400 hover:text-zinc-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 aria-expanded:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200 dark:aria-expanded:text-zinc-200`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-5M12 8h.01" />
        </svg>
      </button>
      {open && createPortal(
        <div ref={bubble} id={id} role="tooltip" data-ui="InfoTip.bubble" data-help={help}
          style={{ left: 0, top: 0, visibility: 'hidden' }}
          className={`fixed z-[70] w-max max-w-[min(22rem,calc(100vw-1rem))] ${HELP_BUBBLE}`}>
          <HelpBody text={helpText(t, help, params)} />
        </div>,
        open.host,
      )}
    </span>
  );
}
