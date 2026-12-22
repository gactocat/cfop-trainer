// A small drawing of Windows 11's Settings → Bluetooth & devices, where a PC
// with Bluetooth has its switch (the Bluetooth guide, SmartCubePanel). Drawn
// as the MAC guide's figures are (MacGuideFigures): abstract on purpose, the
// switch ringed in the app's green, the other rows and menu items as grey
// bars, in the theme's colours. Its words are Windows' own in the app's
// language, passed in.
import { BAR, FRAME, Figure, LINE, PAGE, Ring, TEXT } from './MacGuideFigures';

/** Windows' own words on the page drawn. */
export interface WindowsBluetoothWords {
  /** The app's title: Settings. */
  settings: string;
  /** The menu item and the page's title: Bluetooth & devices. */
  page: string;
  /** The row with the switch: Bluetooth. */
  bluetooth: string;
  /** The switch's state beside it: On. */
  on: string;
}

/** Windows' accent colour, which fills a switch that is on. */
const ACCENT = 'fill-sky-700 dark:fill-sky-400';
const GLYPH = 'fill-none stroke-zinc-500 dark:stroke-zinc-400';

/** A row of the page: a card with an icon's place, two bars and a chevron. */
const Row = ({ y }: { y: number }) => (
  <g>
    <rect x={136} y={y} width={158} height={22} rx={4} className={PAGE} />
    <rect x={143} y={y + 7.5} width={7} height={7} rx={1.5} className={BAR} />
    <rect x={157} y={y + 6} width={56} height={4} rx={2} className={BAR} />
    <rect x={157} y={y + 13} width={84} height={3.5} rx={1.75} className={BAR} />
    <path d={`m284 ${y + 8} 3 3-3 3`} className={GLYPH} strokeWidth={1.2} />
  </g>
);

/** A menu item that is not the one open: an icon's place and a bar. */
const MenuItem = ({ y, w }: { y: number; w: number }) => (
  <g>
    <rect x={16} y={y - 3.5} width={7} height={7} rx={1.5} className={BAR} />
    <rect x={29} y={y - 2} width={w} height={4} rx={2} className={BAR} />
  </g>
);

/** Settings → Bluetooth & devices, its Bluetooth switch on and ringed. */
export function WindowsBluetoothFigure({ words }: { words: WindowsBluetoothWords }) {
  return (
    <Figure ui="windows-bluetooth" owner="SmartCubePanel" width={300} height={150} max="max-w-sm" className="mx-auto">
      <rect x={0.5} y={0.5} width={299} height={149} rx={8} className={`${FRAME} ${LINE}`} strokeWidth={1} />
      {/* The title bar: the app's name, and minimise, maximise and close. */}
      <text x={12} y={15} className={TEXT} fontSize={8}>{words.settings}</text>
      <g className={GLYPH} strokeWidth={1}>
        <path d="M244 11h8" />
        <rect x={262.5} y={7.5} width={7} height={7} />
        <path d="m280 7.5 7 7m0-7-7 7" />
      </g>
      {/* The menu: the account, the search box, and the items, Bluetooth & devices open. */}
      <circle cx={20} cy={36} r={8} className={BAR} />
      <rect x={33} y={31} width={50} height={4.5} rx={2.25} className={BAR} />
      <rect x={33} y={39} width={36} height={3.5} rx={1.75} className={BAR} />
      <rect x={8} y={51} width={118} height={14} rx={4} className={PAGE} />
      <rect x={15} y={56} width={48} height={4} rx={2} className={BAR} />
      <MenuItem y={78} w={34} />
      <rect x={8} y={85} width={118} height={16} rx={4} className={PAGE} />
      <rect x={8} y={89} width={2.5} height={8} rx={1.25} className={ACCENT} />
      <g transform="translate(15.5 89) scale(0.333)" className="fill-none stroke-zinc-600 dark:stroke-zinc-300" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path d="m7 7 10 10-5 5V2l5 5L7 17" />
      </g>
      <text x={29} y={96} className={TEXT} fontSize={7.5} fontWeight={600}>{words.page}</text>
      <MenuItem y={110} w={46} />
      <MenuItem y={124} w={40} />
      <MenuItem y={138} w={22} />
      {/* The page: its title, the Bluetooth row with its switch, then the other rows. */}
      <text x={136} y={42} className={TEXT} fontSize={11} fontWeight={600}>{words.page}</text>
      <rect x={136} y={52} width={158} height={30} rx={4} className={PAGE} />
      <g transform="translate(140 60) scale(0.58)" className="fill-none stroke-zinc-600 dark:stroke-zinc-300" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="m7 7 10 10-5 5V2l5 5L7 17" />
      </g>
      <text x={157} y={65} className={TEXT} fontSize={8.5} fontWeight={600}>{words.bluetooth}</text>
      <rect x={157} y={70} width={56} height={3.5} rx={1.75} className={BAR} />
      <text x={249} y={70.5} textAnchor="end" className={TEXT} fontSize={7.5}>{words.on}</text>
      <rect x={258} y={60.5} width={26} height={13} rx={6.5} className={ACCENT} />
      <circle cx={277.5} cy={67} r={3.5} className="fill-white dark:fill-zinc-900" />
      <Ring x={258} y={60.5} w={26} h={13} r={6.5} />
      <Row y={88} />
      <Row y={114} />
    </Figure>
  );
}
