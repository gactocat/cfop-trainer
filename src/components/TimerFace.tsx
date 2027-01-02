'use client';

import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { HOLD_MS } from '@/lib/hold-timer';
import { GUIDE, NOTICE_TEXT } from './ui';

/**
 * The timer until there is a result: a line over the digits (`tc-over`), the digits
 * (`tc-digits`) and what to do now under them (`tc-line`), on the page's ground with
 * nothing drawn round them (solve-timer.css). `onPress`: a press starts, anywhere in
 * the room under the cube down to the window's foot, and nowhere else. The hold is a
 * line under the digits, which the frame's stage fills and keeps.
 */
export function TimerFace({ label, onPress, children }: { label: string; onPress?: (event: ReactPointerEvent) => void; children: ReactNode }) {
  return (
    <div data-ui="TimerFace" className="tc-face" style={{ '--tc-hold': `${HOLD_MS}ms` } as CSSProperties}>
      {onPress && (
        <div data-ui="TimerFace.area" role="button" tabIndex={0} aria-label={label} className="tc-area press-none"
          // Not through a dialog over the page, whose presses React hands on to what holds it.
          onPointerDown={(event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); }} />
      )}
      {children}
      <span aria-hidden data-ui="TimerFace.hold" className="tc-hold" />
    </div>
  );
}

/** What to do now, in one line under the digits: by touch, and where a keyboard is likely (`keys`). Its words are messages' `timer.…`. */
export function NextAction({ touch, keys = touch }: { touch: string; keys?: string }) {
  return (
    <p data-ui="TimerFace.next" className={`tc-says ${GUIDE}`}>
      <span className="keyboard:hidden">{touch}</span><span className="hidden keyboard:inline">{keys}</span>
    </p>
  );
}

/** Why the smart cube is not connected, in place of what to do now: two lines at most, the whole of it in its tooltip and in the smart cube dialog. */
export function TimerProblem({ text }: { text: string }) {
  return <p data-ui="TimerFace.problem" role="alert" title={text} className={`line-clamp-2 text-read leading-5 ${NOTICE_TEXT}`}>{text}</p>;
}
