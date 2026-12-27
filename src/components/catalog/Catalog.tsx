'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useColorTheme } from '@/hooks/useColorTheme';
import { isNativeApp } from '@/lib/native';
import { buttonClass, CopyButton, GUIDE, INPUT, LinkChip, Segmented } from '../ui';
import { BASICS } from './basics';
import { CONTROLS } from './controls';
import { CUBE } from './cube';
import { anchorOf, fullName, marksOf, OpenedProvider, Specimen, useOpened, useSay } from './frame';
import { GROUPS, PART_IDS, PARTS, SCREENS, type CatalogPart, type GroupId, type PartId } from './parts';
import { RECORDS } from './records';
import { SURFACES } from './surfaces';
import { WORDS } from './words';

// The component catalog (docs/dev-mode.md): the app's own parts with sample
// data, each with the names to call it by, its variants and where it is.
// Nothing here saves: a specimen keeps what is pressed to itself, or does
// nothing (Still). `?only=<part>` draws one part alone, for the frame that
// shows it at a phone's width.

const SPECIMENS: Record<PartId, Readonly<Record<string, ReactNode>>> = { ...BASICS, ...CONTROLS, ...SURFACES, ...WORDS, ...CUBE, ...RECORDS };
const GROUP_IDS = Object.keys(GROUPS) as GroupId[];
const partOf = (id: PartId): CatalogPart => PARTS[id];
const PHONE = 390;
/** The page's own layout, here and not in classes, which would go into the one style sheet every visitor fetches. */
const LAYOUT = `
[data-ui="Catalog"] :is(article, section, [data-catalog-variant]) { scroll-margin-top: calc(var(--app-header) + env(safe-area-inset-top) + 0.5rem) }
[data-ui="Catalog.index"], [data-ui="Catalog.phone"] { display: none }
[data-ui="Catalog"] [data-away] { visibility: hidden; height: 0; padding: 0; border: 0; overflow: hidden }
@media (width >= 56rem) { [data-catalog-variant][data-pair] { width: calc(50% - 0.75rem) } }
@media (width >= 64rem) {
  [data-ui="Catalog"] { display: grid; grid-template-columns: 11rem minmax(0, 1fr); gap: 2rem }
  [data-ui="Catalog.index"] { display: block; position: sticky; top: calc(var(--app-header) + 1.5rem); max-height: calc(100dvh - var(--app-header) - 3rem) }
  [data-ui="Catalog.phone"] { display: inline-flex }
  [data-ui="Catalog.groups"] { display: none }
}`;
const CODES = 3;

const plain = (text: string) => text.normalize('NFKC').toLowerCase();
/** Everything a part can be found by: both sides' names, its variants', its marks and its line. */
const WORDS_OF = new Map(PART_IDS.map((id) => {
  const part = partOf(id);
  return [id, plain([id, ...part.name, ...part.code, ...part.ui ?? [], ...part.use, ...Object.entries(part.variants).flat(), part.file].join('\n'))];
}));
const matches = (id: PartId, query: string) => plain(query).split(/\s+/).every((word) => WORDS_OF.get(id)!.includes(word));

function Specimens({ id }: { id: PartId }) {
  const part = partOf(id);
  const wide = (variant: string) => part.wide === true || (part.wide?.includes(variant) ?? false);
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
      {Object.keys(part.variants).map((variant) => <Specimen key={variant} part={id} variant={variant} wide={wide(variant)} pair={wide(variant) && part.pairs === true}>{SPECIMENS[id][variant]}</Specimen>)}
    </div>
  );
}

/** The part alone in a page as wide as a phone, so the app's own media queries choose what is drawn. */
function PhoneFrame({ id }: { id: PartId }) {
  const say = useSay();
  return (
    <iframe src={`/components?only=${id}&theme=${document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'}`} title={say([`${partOf(id).name[0]}（スマホ幅）`, `${partOf(id).name[1]} at a phone's width`])}
      style={{ width: PHONE, height: 320 }} className="max-w-full rounded-xl border border-zinc-300 dark:border-zinc-700" />
  );
}

function Part({ id, shown, alone = false }: { id: PartId; shown: boolean; alone?: boolean }) {
  const say = useSay();
  const part = partOf(id);
  const phone = useOpened(`phone:${id}`);
  const framed = phone.on && !alone;
  const more = part.code.length - CODES;
  return (
    <article id={alone ? undefined : anchorOf(id)} data-ui="Catalog.part" data-catalog-part={id} {...marksOf(id)} data-away={shown ? undefined : ''}
      className={`space-y-3 ${alone ? '' : 'border-t border-zinc-200 py-5 dark:border-zinc-800'}`}>
      <div>
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="text-base font-semibold"><a href={`#${anchorOf(id)}`} className="press-dim hover:underline focus-visible:outline-2 focus-visible:outline-emerald-600">{say(part.name)}</a></h3>
            <span translate="no" title={part.code.join(', ')} className="min-w-0 break-words font-mono text-xs text-zinc-500 dark:text-zinc-400">{part.code.slice(0, CODES).join(', ')}{more > 0 && ` +${more}`}</span>
          </div>
          <span className="flex shrink-0 items-center gap-1">
            {!alone && !isNativeApp() && (
              <button type="button" data-ui="Catalog.phone" aria-pressed={phone.on} onClick={phone.toggle} className={`${buttonClass(phone.on ? 'pressed' : 'secondary', 'sm')}`}>{say(['スマホ幅', 'Phone width'])}</button>
            )}
            <CopyButton text={fullName(id)} label={say([`${part.name[0]} の名前をコピー`, `Copy the name of ${part.name[1]}`])} />
          </span>
        </div>
        <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{say(part.use)}</p>
        {part.rule && <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{say(['決まり', 'Rule'])}: {say(part.rule)}</p>}
      </div>
      {framed ? <PhoneFrame id={id} /> : <Specimens id={id} />}
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
        <span>{say(['使う画面', 'Used in'])}</span>
        {part.where.map((screen) => <LinkChip key={screen} href={SCREENS[screen].href}>{say(SCREENS[screen].name)}</LinkChip>)}
        {part.ui && <span translate="no" className="min-w-0 break-words font-mono text-[11px]">data-ui: {part.ui.join(', ')}</span>}
      </p>
    </article>
  );
}

/** Light or dark for this page alone: the app's setting is not touched, and the page left is as it was. */
function useTheme(asked: string | null) {
  const { dark } = useColorTheme();
  const [chosen, setChosen] = useState<'light' | 'dark' | null>(asked === 'light' || asked === 'dark' ? asked : null);
  const own = dark ? 'dark' : 'light';
  useLayoutEffect(() => {
    if (!chosen) return;
    document.documentElement.dataset.theme = chosen;
    return () => { document.documentElement.dataset.theme = own; };
  }, [chosen, own]);
  return [chosen ?? own, setChosen] as const;
}

/** One part, in a frame: only it, and the frame as tall as it is. */
function Alone({ id, theme }: { id: PartId; theme: string | null }) {
  useTheme(theme);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = window.frameElement as HTMLElement | null;
    if (!frame || !box.current) return;
    const fit = new ResizeObserver(([entry]) => { frame.style.height = `${Math.ceil(entry.contentRect.height) + 50}px`; });
    fit.observe(box.current);
    return () => fit.disconnect();
  }, []);
  return (
    <>
      <style>{'[data-ui^="AppHeader"], [data-dev-layer] { display: none !important }'}</style>
      <div ref={box} data-ui="Catalog.alone"><OpenedProvider><Specimens id={id} /></OpenedProvider></div>
    </>
  );
}

function Everything() {
  const say = useSay();
  const [query, setQuery] = useState('');
  const [theme, setTheme] = useTheme(null);
  const found = useMemo(() => new Set(PART_IDS.filter((id) => matches(id, query))), [query]);
  const groups = GROUP_IDS.map((group) => ({ group, ids: PART_IDS.filter((id) => partOf(id).group === group) }));
  // The page came before what an address points at, so the browser could not go there by itself.
  useEffect(() => {
    const target = window.location.hash && document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
    if (target) target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, []);
  return (
    <div data-ui="Catalog">
      <style>{LAYOUT}</style>
      <nav data-ui="Catalog.index" aria-label={say(['目次', 'Index'])} className="space-y-4 self-start overflow-y-auto overscroll-contain text-[13px]">
        {groups.map(({ group, ids }) => (
          <div key={group} hidden={!ids.some((id) => found.has(id))}>
            <a href={`#group-${group}`} className="press-dim font-semibold text-zinc-700 hover:underline dark:text-zinc-300">{say(GROUPS[group])}</a>
            <ul className="mt-1">
              {ids.map((id) => <li key={id} hidden={!found.has(id)}><a href={`#${anchorOf(id)}`} className="press-dim block py-0.5 text-zinc-600 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100">{say(partOf(id).name)}</a></li>)}
            </ul>
          </div>
        ))}
      </nav>
      <div className="min-w-0">
        <div data-ui="Catalog.tools" className="space-y-3 pb-6">
          <div className="flex flex-wrap items-center gap-3">
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={say(['部品を探す', 'Find a part'])} placeholder={say(['名前やコードで探す', 'Find by name or code'])} className={`${INPUT} max-w-xs flex-1`} />
            <span role="status" className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{say([`${found.size} 件`, `${found.size} parts`])}</span>
            <Segmented className="ml-auto" label={say(['テーマ', 'Theme'])} value={theme} onChange={setTheme} options={[{ value: 'light', label: say(['ライト', 'Light']) }, { value: 'dark', label: say(['ダーク', 'Dark']) }]} />
          </div>
          <nav aria-label={say(['分類', 'Groups'])} data-ui="Catalog.groups" className="flex flex-wrap gap-2">
            {groups.map(({ group }) => <a key={group} href={`#group-${group}`} className={buttonClass('secondary', 'sm')}>{say(GROUPS[group])}</a>)}
          </nav>
        </div>
        {found.size === 0 && <p className={`py-6 text-center ${GUIDE}`}>{say(['見つかりません。別の言葉で探してください。', 'Nothing found. Try another word.'])}</p>}
        {groups.map(({ group, ids }) => (
          <section key={group} id={`group-${group}`} aria-labelledby={`group-${group}-name`} data-away={ids.some((id) => found.has(id)) ? undefined : ''} className="pb-6">
            <h2 id={`group-${group}-name`} className="pb-2 text-lg font-semibold">{say(GROUPS[group])}</h2>
            {/* Out of sight, not taken away: what was pressed in a specimen stays, and it keeps its width, which a chart is drawn by. */}
            {ids.map((id) => <Part key={id} id={id} shown={found.has(id)} />)}
          </section>
        ))}
      </div>
    </div>
  );
}

export default function Catalog() {
  const params = useSearchParams();
  const only = params.get('only');
  if (only && Object.hasOwn(PARTS, only)) return <Alone id={only as PartId} theme={params.get('theme')} />;
  return <OpenedProvider><Everything /></OpenedProvider>;
}
