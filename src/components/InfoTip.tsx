'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { placeFloating, useDismiss } from '@/hooks/useFloating';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import type { HelpId } from '@/i18n/help';
import { helpHtml } from '@/lib/help-markup';
import { HELP_BUBBLE, HelpBody, helpText } from './HelpText';
import { FLOATING, TOUCH_TARGET } from './ui';

/**
 * The (i) beside a name, with its help text (i18n/help.ts) in a bubble.
 * A mouse previews it on hover and a click keeps it open; a tap opens it.
 * It closes on a tap outside, Escape, scrolling or resizing. The bubble is
 * fixed to the window, in the open dialog's top layer when there is one,
 * else in the body (out of any header or panel that would clip it), so
 * nothing around the icon moves.
 */
const OPEN_EVENT = 'infotip:open';

export function InfoTip({ help, params, className = '' }: {
  help: HelpId;
  params?: Record<string, string | number>;
  className?: string;
}) {
  const { t } = useT();
  const button = useTimerSample() !== 'today';
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  // How it was opened, and where its bubble goes.
  const [open, setOpen] = useState<{ by: 'hover' | 'pin'; host: HTMLElement } | null>(null);
  const hide = useCallback(() => setOpen(null), []);
  const show = (by: 'hover' | 'pin') => {
    const host = trigger.current?.closest('dialog') ?? document.body;
    setOpen({ by, host });
  };

  useLayoutEffect(() => {
    if (open && bubble.current && trigger.current) placeFloating(bubble.current, trigger.current);
  }, [open]);

  // Find in page reaching this (i)'s text written into the page (InfoTipText) opens it.
  useEffect(() => {
    const reveal = (event: Event) => {
      if ((event as CustomEvent<HelpId>).detail !== help) return;
      setOpen({ by: 'pin', host: trigger.current?.closest('dialog') ?? document.body });
    };
    window.addEventListener(OPEN_EVENT, reveal);
    return () => window.removeEventListener(OPEN_EVENT, reveal);
  }, [help]);

  // A tap that closes an open bubble does only that; another (i) still opens at once.
  useDismiss(!!open, [trigger, bubble], trigger, hide, (target) => open?.by === 'pin' && !target.closest?.('[data-ui="InfoTip"]'));

  return (
    <span data-ui="InfoTip" data-help={help} className={`inline-flex align-middle ${className}`}>
      <button ref={trigger} type="button" data-readonly-allowed
        aria-label={t('common.moreInfo')} aria-expanded={!!open}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse' && !open) show('hover'); }}
        onPointerLeave={(event) => { if (event.pointerType === 'mouse' && open?.by === 'hover') hide(); }}
        onClick={() => { if (open?.by === 'pin') hide(); else show('pin'); }}
        className={`${TOUCH_TARGET} -m-1.5 inline-flex size-control touch-manipulation items-center justify-center rounded-full text-faint hover:text-body focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 aria-expanded:text-body`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-5M12 8h.01" />
        </svg>
      </button>
      {open && createPortal(
        <div ref={bubble} id={id} role="tooltip" data-ui="InfoTip.bubble" data-help={help}
          style={{ left: 0, top: 0, visibility: 'hidden' }}
          className={`fixed z-[70] w-max max-w-[min(22rem,calc(100vw-1rem))] ${FLOATING} ${HELP_BUBBLE}`}>
          <HelpBody text={helpText(t, help, params, button)} />
        </div>,
        open.host,
      )}
    </span>
  );
}

/**
 * An (i)'s text written into the page, closed, for a screen whose (i) is
 * drawn only on the client (in the app header), so the server's HTML has
 * it as a collapsed section's text, for search engines too. It is
 * `hidden="until-found"`: out of sight and of the layout through
 * content-visibility (not display: none), yet find in page reaches it, and
 * then opens the (i) instead of showing it here. React writes `hidden` only
 * as a boolean (display: none), so the element is written as HTML.
 */
export function InfoTipText({ help }: { help: HelpId }) {
  const { t } = useT();
  const button = useTimerSample() !== 'today';
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const found = (event: Event) => {
      window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: help }));
      const text = event.target as HTMLElement;
      requestAnimationFrame(() => text.setAttribute('hidden', 'until-found'));
    };
    el.addEventListener('beforematch', found);
    return () => el.removeEventListener('beforematch', found);
  }, [help]);
  return (
    <div ref={box} data-ui="InfoTip.text" data-help={help} className="sr-only"
      dangerouslySetInnerHTML={{ __html: `<div hidden="until-found">${helpHtml(helpText(t, help, undefined, button))}</div>` }} />
  );
}
