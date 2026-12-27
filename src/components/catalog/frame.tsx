'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { useT } from '@/hooks/useT';
import { CATALOG_FILE, CATALOG_NAME, CATALOG_OPENED } from '@/lib/dev-mode/note-target';
import { isNativeApp } from '@/lib/native';
import { buttonClass, CopyIcon, CubeIcon, PlayIcon } from '../ui';
import { PARTS, type CatalogPart, type PartId, type Say } from './parts';

/** The catalog's own words in the language shown: Japanese, else English (parts.ts). */
export function useSay() {
  const { locale } = useLocale();
  return useMemo(() => (words: Say) => words[locale === 'ja' ? 0 : 1], [locale]);
}

/** What a part or a variant is called where nobody sees the page: in chat (copied) and in a note's target. */
export function fullName(id: PartId, variant?: string): string {
  const part: CatalogPart = PARTS[id];
  return variant ? `${part.name[0]}「${part.variants[variant]}」（${part.code[0]} / ${variant}）` : `${part.name[0]}（${part.code[0]}）`;
}

/** The address of a part, or of one of its variants, on the page. */
export const anchorOf = (id: PartId, variant?: string) => (variant ? `${id}.${variant}` : id);

/** The names a developer note takes from a part's entry or a specimen (note-target.ts). */
export const marksOf = (id: PartId, variant?: string) => ({ [CATALOG_NAME]: fullName(id, variant), [CATALOG_FILE]: PARTS[id].file });

/** The one heavy thing on the page: a live 3D cube, or a page in a frame. Another one opened closes it. */
const OpenedContext = createContext<{ opened: string | null; open: (key: string | null) => void }>({ opened: null, open: () => {} });
export function OpenedProvider({ children }: { children: ReactNode }) {
  const [opened, open] = useState<string | null>(null);
  return <OpenedContext.Provider value={useMemo(() => ({ opened, open }), [opened])}>{children}</OpenedContext.Provider>;
}
export function useOpened(key: string) {
  const { opened, open } = useContext(OpenedContext);
  return { on: opened === key, toggle: () => open(opened === key ? null : key) };
}

/** A live 3D cube, drawn from a press until another one is started. */
export function LiveCube({ name, children }: { name: string; children: ReactNode }) {
  const say = useSay();
  const { on, toggle } = useOpened(`cube:${name}`);
  return (
    <div className="flex flex-col items-center gap-2" style={{ width: 160 }}>
      <div style={{ height: 160 }} className="flex w-full items-center justify-center rounded-xl border border-dashed border-zinc-300 text-zinc-300 dark:border-zinc-700 dark:text-zinc-700">
        {on ? children : <CubeIcon className="size-16" />}
      </div>
      <button type="button" data-catalog-live={on ? 'on' : 'off'} onClick={toggle} className={buttonClass('secondary', 'sm')}>
        {!on && <PlayIcon className="size-3.5" />}{say(on ? ['閉じる', 'Close'] : ['3D を表示', 'Show 3D'])}
      </button>
    </div>
  );
}

/** A real page in a frame, only its top `height` px, from a press. Its own code runs there, so it is as that page is. */
export function LivePage({ name, href, height }: { name: string; href: string; height: number }) {
  const say = useSay();
  const { on, toggle } = useOpened(`page:${name}`);
  if (isNativeApp()) return <p className="text-xs text-zinc-500 dark:text-zinc-400">{say(['Web サイトの画面で見る。', 'Shown on the website.'])}</p>;
  return (
    <div className="flex w-full items-center gap-3">
      <div className="min-w-0 flex-1 overflow-hidden border border-dashed border-zinc-300 dark:border-zinc-700" style={{ height }}>
        {on && <iframe src={href} title={name} tabIndex={-1} className="pointer-events-none w-full" style={{ height: 600 }} />}
      </div>
      <button type="button" data-catalog-live={on ? 'on' : 'off'} onClick={toggle} className={buttonClass('secondary', 'sm')}>{say(on ? ['閉じる', 'Close'] : ['表示', 'Show'])}</button>
    </div>
  );
}

const stop = (event: SyntheticEvent) => { event.preventDefault(); event.stopPropagation(); };
/**
 * A specimen that would lead away or save if it were used: it is drawn and
 * looks pressed, and nothing comes of it. Not `inert`, which the pen could
 * not pick.
 */
export function Still({ children, className = 'contents' }: { children: ReactNode; className?: string }) {
  return (
    <div data-catalog-still="" className={className} onClickCapture={stop} onSubmitCapture={stop}
      onKeyDownCapture={(event) => { if (event.key === 'Enter' || event.key === ' ') stop(event); }}>
      {children}
    </div>
  );
}

/** Whatever takes the focus as it is drawn (the picking bar) gives it back, so the page opens on nothing. */
export function Unfocused({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); }, []);
  return <div ref={box} className="w-full">{children}</div>;
}

/** A specimen under its name; the name copies what the part and the variant are called. */
export function Specimen({ part, variant, wide, pair, children }: { part: PartId; variant: string; wide: boolean; pair: boolean; children: ReactNode }) {
  const say = useSay();
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const name = say([(PARTS[part] as CatalogPart).variants[variant], variant]);
  const copy = say([`「${name}」の名前をコピー`, `Copy the name of ${name}`]);
  return (
    <div id={anchorOf(part, variant)} data-ui="Catalog.specimen" data-catalog-variant={variant} data-pair={pair || undefined} {...marksOf(part, variant)}
      // A dialog it opens is outside it: a note there takes the names of the one pressed last.
      onPointerDownCapture={(event) => {
        document.querySelectorAll(`[${CATALOG_OPENED}]`).forEach((one) => one.removeAttribute(CATALOG_OPENED));
        event.currentTarget.setAttribute(CATALOG_OPENED, '');
      }}
      className={`flex min-w-0 max-w-full flex-col items-start gap-1.5 ${wide ? 'w-full' : ''}`}>
      <button type="button" data-ui="Catalog.copyName" aria-label={copy} title={copy}
        onClick={() => navigator.clipboard.writeText(fullName(part, variant)).then(() => setCopied(true), (error) => console.warn('Could not copy', error))}
        className="inline-flex max-w-full items-center gap-1 rounded text-left text-[11px] leading-5 text-zinc-500 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-zinc-400 dark:hover:text-zinc-100">
        <span className="min-w-0">{name}</span>
        {copied ? <span role="status" className="shrink-0 text-emerald-700 dark:text-emerald-300">{t('common.copied')}</span> : <CopyIcon className="size-3 shrink-0 opacity-60" />}
      </button>
      {/* No wider than the page: a wide one scrolls in its own box, never the page. A link in it leads nowhere; the part's screens are named below it. */}
      <div onClickCapture={(event) => { if ((event.target as Element).closest('a[href]')) stop(event); }}
        className={`flex min-h-7 max-w-full items-center ${wide ? 'w-full' : ''}`}>{children}</div>
    </div>
  );
}
