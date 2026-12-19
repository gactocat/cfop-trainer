// Small drawings of the screens the MAC guide's steps point to: the
// browser's address bar, its Bluetooth page, its flags page, and macOS's
// Control Center. Abstract on purpose: the parts to press ringed in the
// app's green, other devices as grey bars, and a made-up cube whose name
// ends as its address does. Drawn in the theme's colours; words are the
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

const MASKED = 'XX:XX:XX:XX:';

// Theme colours as SVG classes.
const PAGE = 'fill-surface';
const FRAME = 'fill-zinc-100 dark:fill-zinc-800';
const LINE = 'stroke-zinc-300 dark:stroke-zinc-700';
const TEXT = 'fill-zinc-700 dark:fill-zinc-200';
const MUTED = 'fill-zinc-400 dark:fill-zinc-500';
const BAR = 'fill-zinc-200 dark:fill-zinc-700';
const RING = 'fill-none stroke-emerald-500 dark:stroke-emerald-400';
const STRONG = 'fill-emerald-700 dark:fill-emerald-300';

/** A figure's frame: small, set into the band, the same in both themes. */
function Figure({ ui, width, height, max = 'max-w-xs', children }: { ui: string; width: number; height: number; max?: string; children: ReactNode }) {
  return (
    <div data-ui={`SmartCubeMacGuide.figure.${ui}`} aria-hidden translate="no"
      className={`${max} overflow-hidden rounded-lg border border-zinc-200 bg-surface-inset p-1.5 dark:border-zinc-800`}>
      <svg viewBox={`-4 -4 ${width + 8} ${height + 8}`} className="block h-auto w-full select-none" fontSize={11}>{children}</svg>
    </div>
  );
}

/** A ring round the part to press. */
const Ring = ({ x, y, w, h, r = 6 }: { x: number; y: number; w: number; h: number; r?: number }) => (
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
 * The browser's Bluetooth page after a scan. `scan` rings Start Scan,
 * `inspect` Start Scan and the cube's Inspect (on a Mac, whose address there
 * is made up), `copy` the cube's address.
 */
export function InternalsFigure({ url, mark, cube: shown }: { url: string; mark: 'scan' | 'inspect' | 'copy'; cube: FigureCube }) {
  const row = (y: number, cube: boolean) => (
    <g key={y}>
      <line x1={12} x2={288} y1={y - 12} y2={y - 12} className={LINE} />
      {cube ? <text x={16} y={y} className={TEXT}>{shown.name}</text> : <rect x={16} y={y - 7} width={58} height={6} rx={3} className={BAR} />}
      {cube && mark === 'copy'
        ? <text x={120} y={y} className="font-mono" fontSize={10}><tspan className={MUTED}>{MASKED}</tspan><tspan className={STRONG} fontWeight={700}>{shown.tail}</tspan></text>
        : <rect x={120} y={y - 7} width={84} height={6} rx={3} className={BAR} />}
      <rect x={236} y={y - 10} width={46} height={14} rx={4} className={FRAME} />
      <text x={259} y={y} textAnchor="middle" className={cube ? TEXT : MUTED} fontSize={9}>Inspect</text>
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
      {mark !== 'copy' && <Ring x={216} y={58} w={66} h={18} r={4} />}
      <text x={16} y={96} className={MUTED} fontSize={9}>Name</text>
      <text x={120} y={96} className={MUTED} fontSize={9}>Address</text>
      {row(114, false)}
      {row(134, true)}
      {row(154, false)}
      {mark === 'inspect' && <Ring x={236} y={124} w={46} h={14} r={4} />}
      {mark === 'copy' && <Ring x={118} y={123} w={88} h={15} r={4} />}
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

/** The Bluetooth rune. */
const BluetoothGlyph = ({ x, y, className }: { x: number; y: number; className: string }) => (
  <path transform={`translate(${x} ${y})`} d="M0 3.5 7 10l-3.5 3.5V0L7 3.5 0 10" className={`fill-none ${className}`} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
);

/**
 * macOS: Control Center from the menu bar, Bluetooth clicked with Option
 * held, and the menu that shows each device's address.
 */
export function ControlCenterFigure({ cube }: { cube: FigureCube }) {
  return (
    <Figure ui="controlCenter" width={340} height={176} max="max-w-sm">
      {/* The menu bar, Control Center's icon ringed: two small toggles, one
          above the other, in a square about the size of the bar's other icons. */}
      <rect x={0} y={0} width={340} height={20} rx={6} className={FRAME} />
      {[150, 172, 194].map((x) => <rect key={x} x={x} y={7} width={10} height={6} rx={2} className={BAR} />)}
      <g transform="translate(226 5)">
        <rect x={0} y={0.5} width={10} height={3.5} rx={1.75} className="fill-none stroke-zinc-600 dark:stroke-zinc-300" strokeWidth={1} />
        <rect x={0} y={6} width={10} height={3.5} rx={1.75} className="fill-none stroke-zinc-600 dark:stroke-zinc-300" strokeWidth={1} />
        <circle cx={1.75} cy={2.25} r={1.75} className="fill-zinc-600 dark:fill-zinc-300" />
        <circle cx={8.25} cy={7.75} r={1.75} className="fill-zinc-600 dark:fill-zinc-300" />
      </g>
      <Ring x={225} y={4.5} w={12} h={11} r={3} />
      <rect x={260} y={7} width={68} height={6} rx={3} className={BAR} />

      {/* Control Center: Wi-Fi, then Bluetooth, ringed, with ⌥ held. */}
      <rect x={8} y={42} width={140} height={126} rx={12} className={PAGE} />
      <rect x={16} y={52} width={124} height={34} rx={17} className={FRAME} />
      <circle cx={33} cy={69} r={11} className={BAR} />
      <rect x={50} y={62} width={40} height={6} rx={3} className={BAR} />
      <rect x={50} y={72} width={28} height={5} rx={2.5} className={BAR} />
      <rect x={16} y={94} width={124} height={34} rx={17} className={FRAME} />
      <circle cx={33} cy={111} r={11} className="fill-white dark:fill-zinc-100" />
      <BluetoothGlyph x={29.5} y={106} className="stroke-blue-500" />
      <text x={50} y={109} className={TEXT} fontSize={10} fontWeight={600}>Bluetooth</text>
      <rect x={50} y={114} width={18} height={5} rx={2.5} className={BAR} />
      <Ring x={16} y={94} w={124} h={34} r={17} />
      <rect x={40} y={140} width={76} height={20} rx={10} className="fill-emerald-600 dark:fill-emerald-500" />
      <text x={78} y={154} textAnchor="middle" className="fill-white" fontSize={10} fontWeight={700}>⌥ + click</text>

      {/* The menu it opens: the cube, its address's end as its name's. */}
      <path d="M152 111h14m-4-4 4 4-4 4" className="fill-none stroke-zinc-400 dark:stroke-zinc-500" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <rect x={170} y={42} width={162} height={126} rx={10} className={PAGE} />
      <text x={180} y={60} className={TEXT} fontSize={10} fontWeight={600}>Bluetooth</text>
      <rect x={300} y={51} width={22} height={12} rx={6} className="fill-blue-500" />
      <circle cx={316} cy={57} r={4.5} className="fill-white" />
      <line x1={180} x2={322} y1={70} y2={70} className={LINE} />
      <circle cx={188} cy={84} r={7} className={BAR} />
      <rect x={200} y={81} width={50} height={6} rx={3} className={BAR} />
      <rect x={200} y={93} width={74} height={5} rx={2.5} className={BAR} />
      <circle cx={188} cy={116} r={7} className={FRAME} />
      <rect x={184} y={112} width={8} height={8} rx={1.5} className="fill-zinc-500 dark:fill-zinc-400" />
      <text x={200} y={120} className={TEXT} fontSize={10}>{cube.name}</text>
      <text x={200} y={136} className="font-mono" fontSize={9.5}><tspan className={MUTED}>{MASKED}</tspan><tspan className={STRONG} fontWeight={700}>{cube.tail}</tspan></text>
      <Ring x={198} y={127} w={96} h={12} r={4} />
      <circle cx={188} cy={156} r={7} className={BAR} />
      <rect x={200} y={153} width={44} height={6} rx={3} className={BAR} />
    </Figure>
  );
}
