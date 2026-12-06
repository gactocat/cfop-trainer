'use client';

import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { placeFloating, useDismiss } from '@/hooks/useFloating';
import { useT } from '@/hooks/useT';
import type { HelpId } from '@/i18n/help';
import { HELP_BUBBLE, HelpBody, helpText } from './HelpText';
import { TOUCH_TARGET } from './ui';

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
    if (open && bubble.current && button.current) placeFloating(bubble.current, button.current);
  }, [open]);

  // A tap that closes an open bubble does only that; another (i) still opens at once.
  useDismiss(!!open, [button, bubble], button, hide, (target) => open?.by === 'pin' && !target.closest?.('[data-ui="InfoTip"]'));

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
