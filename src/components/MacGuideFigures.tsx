// Small drawings of the screens the MAC guide's steps point to: the
// browser's address bar, its Bluetooth page and its flags page. Abstract on
// purpose: the parts to press ringed in the app's green, other devices as
// grey bars, and a made-up cube whose name ends as its address does. Drawn in the theme's colours; words are the
// browser's own (English on those pages) or none.
import type { ReactNode } from 'react';
import { nameMacSuffix } from '@/lib/smart-cube/device-info';

/** The cube drawn: its name and the end of its address, which the name's end gives. */
export interface FigureCube { name: string; tail: string }

/** The connected cube when its name is short and ends in four hex digits, else a made-up one. */
export function figureCube(name: string | null): FigureCube {
  const suffix = nameMacSuffix(name ?? '');
  if (name && suffix?.length === 4 && name.length <= 14) return { name, tail: `${suffix.slice(0, 2)}:${suffix.slice(2)}` };
  return { name: 'GANi4_ABCD', tail: 'AB:CD' };
}

// Theme colours as SVG classes.
export const PAGE = 'fill-surface';
export const FRAME = 'fill-zinc-100 dark:fill-zinc-800';
export const LINE = 'stroke-zinc-300 dark:stroke-zinc-700';
export const TEXT = 'fill-zinc-700 dark:fill-zinc-200';
export const MUTED = 'fill-zinc-400 dark:fill-zinc-500';
export const BAR = 'fill-zinc-200 dark:fill-zinc-700';
export const RING = 'fill-none stroke-emerald-500 dark:stroke-emerald-400';
export const STRONG = 'fill-emerald-700 dark:fill-emerald-300';

/** A figure's frame: small, set into the band, the same in both themes. `ui` names it under `owner`'s data-ui. */
export function Figure({ ui, owner = 'SmartCubeMacGuide', width, height, max = 'max-w-xs', className = '', children }: {
  ui: string; owner?: string; width: number; height: number; max?: string; className?: string; children: ReactNode;
}) {
  return (
    <div data-ui={`${owner}.figure.${ui}`} aria-hidden translate="no"
      className={`${max} ${className} overflow-hidden rounded-surface border border-zinc-200 bg-surface-inset p-item dark:border-zinc-800`}>
      <svg viewBox={`-4 -4 ${width + 8} ${height + 8}`} className="block h-auto w-full select-none" fontSize={11}>{children}</svg>
    </div>
  );
}

/** A ring round the part to press. */
export const Ring = ({ x, y, w, h, r = 6 }: { x: number; y: number; w: number; h: number; r?: number }) => (
  <rect x={x - 3} y={y - 3} width={w + 6} height={h + 6} rx={r + 3} className={RING} strokeWidth={2} />
);

/** Where a browser window's page starts, below its top. */
const PAGE_Y = 46;

/**
 * A browser window's top: its tab, its address bar with `url`, with room
 * under the bar so the bar and its ring are whole above the page.
 */
function BrowserTop({ url, ringBar = false }: { url: string; ringBar?: boolean }) {
  return (
    <>
      <path d={`M0 8a8 8 0 0 1 8-8h284a8 8 0 0 1 8 8v${PAGE_Y - 8}H0Z`} className={FRAME} />
      {[10, 20, 30].map((cx) => <circle key={cx} cx={cx} cy={10} r={3} className={BAR} />)}
      <rect x={44} y={3} width={90} height={14} rx={4} className={PAGE} />
      <rect x={12} y={21} width={276} height={18} rx={9} className={PAGE} />
      <text x={24} y={34} className={`${TEXT} font-mono`} fontSize={10}>{url.length > 41 ? `${url.slice(0, 39)}…` : url}</text>
      {ringBar && <Ring x={12} y={21} w={276} h={18} r={9} />}
    </>
  );
}

/** A browser window's page, from below its top to `bottom`. */
const BrowserPage = ({ bottom }: { bottom: number }) => (
  <rect x={0} y={PAGE_Y} width={300} height={bottom - PAGE_Y} className={PAGE} />
);

/** Paste the URL into the address bar. */
export function AddressBarFigure({ url }: { url: string }) {
  return (
    <Figure ui="address" width={300} height={76}>
      <BrowserTop url={url} ringBar />
      <BrowserPage bottom={76} />
      <rect x={16} y={58} width={120} height={6} rx={3} className={BAR} />
    </Figure>
  );
}

/**
 * The browser's Bluetooth page after a scan: `scan` rings Start Scan, `copy`
 * the cube's Manufacturer Data, whose bytes after the first three are its
 * MAC backwards (so its name's end shows there, its bytes swapped).
 */
export function InternalsFigure({ url, mark, cube: shown }: { url: string; mark: 'scan' | 'copy'; cube: FigureCube }) {
  const [hi, lo] = shown.tail.toLowerCase().split(':');
  const row = (y: number, cube: boolean) => (
    <g key={y}>
      <line x1={12} x2={288} y1={y - 12} y2={y - 12} className={LINE} />
      {cube ? <text x={16} y={y} className={TEXT} fontSize={10}>{shown.name}</text> : <rect x={16} y={y - 7} width={58} height={6} rx={3} className={BAR} />}
      <rect x={104} y={y - 7} width={48} height={6} rx={3} className={BAR} />
      {cube
        ? <text x={170} y={y} className="font-mono" fontSize={9}><tspan className={TEXT}>0x0001 0x000000</tspan><tspan className={STRONG} fontWeight={700}>{lo}{hi}</tspan><tspan className={TEXT}>…</tspan></text>
        : <rect x={170} y={y - 7} width={96} height={6} rx={3} className={BAR} />}
    </g>
  );
  return (
    <Figure ui={`internals-${mark}`} width={300} height={166}>
      <BrowserTop url={url} />
      <BrowserPage bottom={166} />
      {/* The Devices heading, Start Scan at its right end above the table. */}
      <text x={16} y={71} className={TEXT} fontSize={11} fontWeight={600}>Devices</text>
      <rect x={216} y={58} width={66} height={18} rx={4} className={FRAME} />
      <text x={249} y={71} textAnchor="middle" className={TEXT} fontSize={10}>Start Scan</text>
      {mark === 'scan' && <Ring x={216} y={58} w={66} h={18} r={4} />}
      <text x={16} y={96} className={MUTED} fontSize={9}>Name</text>
      <text x={104} y={96} className={MUTED} fontSize={9}>Address</text>
      <text x={170} y={96} className={mark === 'copy' ? TEXT : MUTED} fontSize={9} fontWeight={mark === 'copy' ? 600 : 400}>Manufacturer Data</text>
      {row(114, false)}
      {row(134, true)}
      {row(154, false)}
      {mark === 'copy' && <Ring x={167} y={123} w={117} h={15} r={4} />}
    </Figure>
  );
}

/** The flags page: the highlighted flag, its menu set to Enabled. */
export function FlagFigure({ url }: { url: string }) {
  return (
    <Figure ui="flag" width={300} height={116}>
      <BrowserTop url={url} />
      <BrowserPage bottom={116} />
      <rect x={10} y={56} width={280} height={52} rx={6} className="fill-amber-100 dark:fill-amber-950" />
      <text x={20} y={74} className={TEXT} fontSize={10} fontWeight={600}>Experimental Web Platform features</text>
      <rect x={20} y={84} width={140} height={5} rx={2.5} className={BAR} />
      <rect x={20} y={94} width={100} height={5} rx={2.5} className={BAR} />
      <rect x={200} y={82} width={80} height={18} rx={4} className={PAGE} />
      <text x={210} y={95} className={TEXT} fontSize={10}>Enabled</text>
      <path d="m266 89 4 4 4-4" className="fill-none stroke-zinc-500" strokeWidth={1.5} />
      <Ring x={200} y={82} w={80} h={18} r={4} />
    </Figure>
  );
}

/** The flags page's foot after a change: the button that restarts the browser. */
export function RelaunchFigure({ url }: { url: string }) {
  return (
    <Figure ui="relaunch" width={300} height={108}>
      <BrowserTop url={url} />
      <BrowserPage bottom={108} />
      <rect x={16} y={58} width={160} height={6} rx={3} className={BAR} />
      <rect x={0} y={76} width={300} height={32} className={FRAME} />
      <rect x={16} y={86} width={120} height={6} rx={3} className={BAR} />
      <rect x={232} y={82} width={56} height={20} rx={5} className="fill-sky-600 dark:fill-sky-500" />
      <g transform="translate(252 84)" className="fill-none stroke-white" strokeWidth={1.6} strokeLinecap="round">
        <path d="M13 8a5 5 0 1 1-1.5-3.6" />
        <path d="M12 1.5V5H8.5" />
      </g>
      <Ring x={232} y={82} w={56} h={20} r={5} />
    </Figure>
  );
}
