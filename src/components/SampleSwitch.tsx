'use client';

import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useDevMode } from '@/hooks/useDevMode';
import { placeFloating, useDismiss } from '@/hooks/useFloating';
import { useSampleChoice } from '@/hooks/useSampleChoice';
import { useT } from '@/hooks/useT';
import type { SampleData } from '@/lib/dev-mode/dev-mode-settings';
import { buttonClass, Icon, LABEL, Segmented } from './ui';

/** A stack of records: the sample data. */
export const SampleIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" /><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></Icon>
);

/**
 * Beside the title of a screen that can show developer mode's sample data
 * (usePastSolves): a small button that opens the choice of sample, the same
 * setting as the admin console's. An outlined icon while the viewer's own
 * records are shown; filled, with the word Sample, while a sample is, so it
 * is also the mark that they are not the viewer's. Nothing unless developer
 * mode is active. `onChoose` runs just before the choice is made.
 */
export function SampleSwitch({ onChoose }: { onChoose?: (sample: SampleData) => void }) {
  const { active } = useDevMode();
  return active ? <Switcher onChoose={onChoose} /> : null;
}

function Switcher({ onChoose }: { onChoose?: (sample: SampleData) => void }) {
  const { t } = useT();
  const { sample, setSample, options } = useSampleChoice();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const hide = useCallback(() => setOpen(false), []);
  const on = sample !== 'none';

  useLayoutEffect(() => {
    if (!open || !list.current || !button.current) return;
    placeFloating(list.current, button.current);
    list.current.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [open]);
  useDismiss(open, [button, list], button, hide, () => true, false);

  // The list is in the body, out of the header's order: the arrows go round
  // its options, and Tab goes on from the button.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab') {
      button.current?.focus({ preventScroll: true });
      hide();
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]?.focus({ preventScroll: true });
  };

  return (
    <span data-ui="SampleSwitch" data-sample={sample} className="inline-flex shrink-0">
      <button ref={button} type="button" title={t('sampleData.title')} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)} className={buttonClass(on ? 'pressed' : 'secondary', 'sm')}>
        <span className="sr-only">{t('sampleData.title')}, {options.find((option) => option.value === sample)?.label}</span>
        <SampleIcon className="size-3.5" />
        {on && <span aria-hidden>{t('sampleData.mark')}</span>}
        <Icon className="-mr-0.5 size-3"><path d="m6 9 6 6 6-6" /></Icon>
      </button>
      {open && createPortal(
        <div ref={list} id={id} role="dialog" aria-label={t('sampleData.title')} data-ui="SampleSwitch.list" onKeyDown={onKeyDown}
          style={{ left: 0, top: 0, visibility: 'hidden' }}
          className="fixed z-[70] w-max max-w-[calc(100vw-1rem)] rounded-xl border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          <p aria-hidden className={`${LABEL} px-1 pb-1.5`}>{t('sampleData.title')}</p>
          <Segmented label={t('sampleData.title')} value={sample} options={options} vertical
            onChange={(next) => {
              button.current?.focus({ preventScroll: true });
              hide();
              if (next === sample) return;
              onChoose?.(next);
              setSample(next);
            }} />
        </div>,
        document.body,
      )}
    </span>
  );
}
