// A solve's share image, drawn on the server by Satori (next/og) from the
// payload the app sends (payload.ts): the same on every device. A card on a
// backdrop, in the app's light or dark theme (LOOKS); square, the Scramble
// panel across the top, its moves on one
// line where they fit; under it the cube as scrambled, the time and its
// figures down the left and the stages as a narrow table on the right, each
// stage's moves under its figures; the logo and the site together at the
// foot. A solve timed by hand, with no stages, has the scramble beside its
// title across the top and the cube beside the time, on a 3:2 image.
// Satori lays out flexbox only, so the stages' table has columns of fixed
// widths worked out from its figures, the moves' size is picked from their
// counted lines (NarrowStages), and the scramble's from its length.
// A share link's card (linkCard) is the same card wide, 1.91:1 as Open
// Graph and X's large card show it: the scramble across the top, the cube
// beside the time, its figures and the stages' times as a band (LinkCard).

import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { LEDGE_RIM_OF_GAP, stripLedge } from '@/lib/ll-strip-ledge';
import { TRAINER_CAP, TRAINER_GLYPHS, trainerLayout } from '@/components/BrandName';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { CubeColour } from '@/lib/smart-cube/holding';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { formatInspection, formatStageTime, formatTimerTime, timerParts } from '@/lib/solve/solve-stats';
import {
  CARD_MARGIN, colourOfLetter, isPracticePayload, LINK_CARD_MARGIN, LINK_IMAGE, PRACTICE_SHARE_IMAGE, SHARE_IMAGE, shareImageSize, SITE,
  type AnySharePayload, type PracticeSharePayload, type SharePayload, type ShareStage,
} from './payload';
import { movesInRuns, paceLine, placeRuns, runScale, smoothPath, type Run, type RunMove, type RunText } from '@/lib/practice-runs';
import { shareText, type ShareTextKey } from './text';

/**
 * The card is laid out in the result screen's CSS pixels, 720 across, and
 * drawn as a card CARD_MARGIN in from the image's edges.
 */
const SCALE = (SHARE_IMAGE.width - CARD_MARGIN * 2) / 720;
const u = (n: number) => n * SCALE;
/** The card's height in its units: square with stages, shorter without (shareImageSize). */
const cardHeight = (payload: SharePayload) => (shareImageSize(payload).height - CARD_MARGIN * 2) / SCALE;

// Tailwind's zinc, as the app's dark theme uses it.
const ZINC = { 50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#9f9fa9', 500: '#71717b', 600: '#52525c', 700: '#3f3f46', 800: '#27272a', 900: '#18181b' };
/** The dark theme, by zinc's steps as the card uses them; panel is its --surface-inset. */
const DARK = { ...ZINC, panel: '#101012', chip: 'rgba(63,63,70,0.6)', cubeBody: ZINC[700], cubeIgnored: ZINC[500], pbFill: 'rgba(2,44,34,0.6)', pbText: '#6ee7b7', pbRing: 'rgba(52,211,153,0.25)' };
/** The light theme, the same steps read the other way: a white card, its panels a step grey. */
const LIGHT = {
  50: '#18181b', 100: '#18181b', 200: '#3f3f46', 300: '#52525c', 400: '#71717b', 500: '#9f9fa9', 600: '#d4d4d8', 700: '#d4d4d8', 800: '#e4e4e7', 900: '#ffffff',
  panel: '#f7f7f8', chip: 'rgba(228,228,231,0.9)', cubeBody: ZINC[500], cubeIgnored: '#babac1',
  // The PB chip as the app's (PbChip): emerald 50, 700 and 600 at a fifth.
  pbFill: '#ecfdf5', pbText: '#047857', pbRing: 'rgba(5,150,105,0.2)',
};
type Palette = typeof DARK;
/**
 * The palette being drawn with. Set by shareCard, which calls every
 * component at once while it is set (expand), so drawings on the server at
 * the same time cannot see each other's.
 */
let T: Palette = DARK;
const rule = () => `${u(1)}px solid ${T[800]}`;
const SANS = 'Geist';
const MONO = 'Geist Mono';
const TIMER = 'Timer Segments';
/** Geist Mono's advance, and the timer face's, in em. */
const MONO_ADVANCE = 0.6;
const TIMER_ADVANCE = 0.816;

type Text = Record<ShareTextKey, string>;

const STAGE_COLOUR: Record<SolveStage, string> = {
  cross: STICKER_COLOURS.blue, f2l1: STICKER_COLOURS.green, f2l2: STICKER_COLOURS.green, f2l3: STICKER_COLOURS.green,
  f2l4: STICKER_COLOURS.green, layer1: STICKER_COLOURS.green, layer2: STICKER_COLOURS.green,
  oll: STICKER_COLOURS.yellow, pll: STICKER_COLOURS.red,
};
const STAGE_LABEL: Record<SolveStage, ShareTextKey> = {
  cross: 'solve.stage.cross', f2l1: 'solve.stage.f2l1', f2l2: 'solve.stage.f2l2', f2l3: 'solve.stage.f2l3',
  f2l4: 'solve.stage.f2l4', layer1: 'solve.stage.layer1', layer2: 'solve.stage.layer2', oll: 'solve.stage.oll', pll: 'solve.stage.pll',
};

/**
 * A sticker's fill: its colour, or grey for one a practice's case leaves out
 * (x). The cube is drawn in the app's look (lib/cube-look.ts): a zinc body
 * for the theme, its ignored stickers a step lighter in the dark and darker
 * in the light, thin gaps and rounded corners.
 */
const stickerFill = (letter: string) => (letter === 'x' ? T.cubeIgnored : STICKER_COLOURS[colourOfLetter(letter)]);

/** Lines `text` takes broken at its spaces, `perLine` characters to a line. */
function lineCount(text: string, perLine: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    const need = used === 0 ? word.length : used + 1 + word.length;
    if (need <= perLine || used === 0) used = need;
    else { lines++; used = word.length; }
  }
  return lines;
}

function Icon({ size, children }: { size: number; children: ReactNode }) {
  return (
    <svg width={u(size)} height={u(size)} viewBox="0 0 24 24" fill="none" stroke={T[400]} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const SCRAMBLE_ICON = (
  <Icon size={16}>
    <path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" /><path d="m18 2 4 4-4 4" />
    <path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" /><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" />
  </Icon>
);
const STAGES_ICON = <Icon size={16}><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

/** The logo: the app's cube and its name, CFOP over Trainer, 28 high (BrandStack). */
function Brand({ logo }: { logo: string }) {
  const h = 28;
  const { at, left, right } = trainerLayout(0.03);
  const markHeight = h * 0.29;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: u(6) }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn by Satori */}
      <img src={logo} width={u(h * (384.8 / 375.3))} height={u(h)} alt="" />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', height: u(h) }}>
        {/* The capitals' top at the icon's: Geist's cap height is 0.7 em, its line box set to it. */}
        <div style={{ display: 'flex', fontFamily: SANS, fontWeight: 800, fontSize: u(h * 0.82), letterSpacing: '-0.02em', lineHeight: 1, height: u(h * 0.82 * 0.7), alignItems: 'center', color: T[100] }}>
          <span>CF</span><span style={{ color: STICKER_COLOURS.green }}>O</span><span>P</span>
        </div>
        <svg width={u((markHeight * (right - left)) / TRAINER_CAP)} height={u(markHeight)} viewBox={`${left} 0 ${right - left} ${TRAINER_CAP}`} fill={T[400]}>
          {TRAINER_GLYPHS.map((glyph, i) => <path key={i} transform={`translate(${at(i)} 0)`} d={glyph.d} />)}
        </svg>
      </div>
    </div>
  );
}

/** A personal best's words under the time, as the result shows them (PbChip): a small green chip. */
function PbChip({ label }: { label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', height: u(24), padding: `0 ${u(10)}px`, borderRadius: u(12), backgroundColor: T.pbFill, border: `${u(1)}px solid ${T.pbRing}`, fontFamily: SANS, fontWeight: 600, fontSize: u(14), letterSpacing: u(0.4), color: T.pbText }}>
      {label}
    </div>
  );
}

/** The time's characters as wide as the timer's face draws them, in em of its size: the thousandths and a +2's + at 0.7. */
function timeWidth(payload: SharePayload): number {
  if (payload.penalty === 'dnf') return 3 * TIMER_ADVANCE;
  const { whole, fraction } = timerParts(payload.penalty === 'plus2' ? payload.ms + 2000 : payload.ms);
  return (whole.length + (fraction.length + (payload.penalty === 'plus2' ? 1 : 0)) * 0.7 + 0.1) * TIMER_ADVANCE;
}

/**
 * The time in the timer's face, the thousandths a size smaller with their
 * foot on the whole seconds' line; a DNF with its time under it. The face's
 * figures fill its em (no descent), so each part is a box of its own size,
 * set down by what it lacks of the full size (Satori left the smaller
 * spans at the row's top under alignItems: flex-end).
 */
function Time({ payload, size }: { payload: SharePayload; size: number }) {
  const { ms, penalty } = payload;
  const part = (text: string, scale: number, gap = 0) => (
    <div style={{ display: 'flex', fontSize: u(size * scale), lineHeight: 1, height: u(size * scale), marginTop: u(size * (1 - scale)), marginLeft: u(size * gap) }}>{text}</div>
  );
  const digits = penalty === 'dnf' ? part('DNF', 1) : (() => {
    const { whole, fraction } = timerParts(penalty === 'plus2' ? ms + 2000 : ms);
    return <>{part(whole, 1)}{part(fraction, 0.7, 0.1)}{penalty === 'plus2' && part('+', 0.7)}</>;
  })();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(6) }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', fontFamily: TIMER, fontWeight: 700, color: T[50] }}>
        {digits}
      </div>
      {penalty === 'dnf' && <span style={{ fontFamily: MONO, fontSize: u(14), color: T[400] }}>({formatTimerTime(ms)})</span>}
      {penalty !== 'dnf' && payload.pb && <PbChip label={payload.pb} />}
    </div>
  );
}

function ColourMark({ colours, size }: { colours: readonly CubeColour[]; size: number }) {
  return (
    <div style={{ display: 'flex', borderRadius: u(3), border: `${u(1)}px solid ${T[600]}`, overflow: 'hidden' }}>
      {colours.map((colour, i) => <div key={i} style={{ width: u(size), height: u(size), backgroundColor: STICKER_COLOURS[colour] }} />)}
    </div>
  );
}

/** An F2L pair's two slot colours, which go under its name; none for a skipped stage. */
const slotOf = (stage: ShareStage) => (!stage.skipped && stage.stage.startsWith('f2l') && stage.colours.length === 2 ? stage.colours : null);

/** Two colours as a 3 px line under a name, left half and right half, in the colour squares' frame (the app's ColourUnderline). */
function SlotLine({ colours }: { colours: readonly CubeColour[] }) {
  return (
    // One gradient with a hard stop rather than two boxes, which Satori draws with a seam between them.
    <div style={{ display: 'flex', position: 'absolute', left: u(-1), right: u(-1), bottom: u(-2), height: u(5), border: `${u(1)}px solid ${T[600]}`, borderRadius: u(2),
      backgroundImage: `linear-gradient(90deg, ${STICKER_COLOURS[colours[0]]} 50%, ${STICKER_COLOURS[colours[1] ?? colours[0]]} 50%)` }} />
  );
}

/** Moves, TPS, inspection and the cross's colour, as a row of labels over a rule over their values (Figures). */
function Figures({ payload, text, width }: { payload: SharePayload; text: Record<ShareTextKey, string>; width: number }) {
  const figures: [string, ReactNode][] = [];
  if (payload.moves !== null) figures.push([text['solve.moves'], String(payload.moves)]);
  if (payload.tps !== null) figures.push(['TPS', payload.tps.toFixed(2)]);
  if (payload.inspectionMs !== null) figures.push([text['solve.inspection'], formatInspection(payload.inspectionMs)]);
  if (payload.cross) figures.push([text['solve.stage.cross'], <div key="c" style={{ display: 'flex', margin: `${u(4)}px 0` }}><ColourMark colours={[payload.cross]} size={14} /></div>]);
  if (figures.length === 0) return null;
  return (
    <div style={{ display: 'flex', width: figures.length > 1 ? u(width) : u(88) }}>
      {figures.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'center', width: '100%', borderBottom: `${u(1)}px solid ${T[800]}`, padding: `0 ${u(4)}px ${u(4)}px`, fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: T[400] }}>
            {label}
          </div>
          <div style={{ display: 'flex', height: u(30), alignItems: 'center', paddingTop: u(6), fontFamily: MONO, fontWeight: 600, fontSize: u(16), color: T[50] }}>
            {value}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A sticker's corners, drawn as a stroke of its own colour with round joins
 * (Satori draws no rounded polygon), and the edge it is set in from its
 * cell's, in the icon's units: what shows is a thin gap round it.
 */
const STICKER_ROUND = 14;
const STICKER_INSET = 10;

/** A face's stickers, `stickers.length / 3` rows of them, from `origin` along `across` and `down` (the face's edges, in pixels). */
function facePaths(origin: readonly [number, number], across: readonly [number, number], down: readonly [number, number], stickers: string) {
  const at = (a: number, d: number) => `${(origin[0] + across[0] * a + down[0] * d).toFixed(1)},${(origin[1] + across[1] * a + down[1] * d).toFixed(1)}`;
  const quad = (a0: number, d0: number, a1: number, d1: number) => `M${at(a0, d0)}L${at(a1, d0)}L${at(a1, d1)}L${at(a0, d1)}Z`;
  const rows = stickers.length / 3;
  // The inset as shares of a sticker's cell, along each edge.
  const gapA = (STICKER_INSET * 3) / Math.hypot(...across);
  const gapD = (STICKER_INSET * rows) / Math.hypot(...down);
  return {
    body: quad(0, 0, 1, 1),
    stickers: [...stickers].map((letter, i) => {
      const r = Math.floor(i / 3);
      const c = i % 3;
      return { d: quad((c + gapA) / 3, (r + gapD) / rows, (c + 1 - gapA) / 3, (r + 1 - gapD) / rows), fill: stickerFill(letter) };
    }),
  };
}

type Point = readonly [number, number];
const minus = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1]];

/** public/logo.svg's viewBox, and so its shape: the cube is drawn in the icon's own frame. */
const LOGO_VIEW = { x: 63.6, y: 68.4, w: 384.8, h: 375.3 } as const;

/**
 * The scrambled cube, drawn flat in the app's icon's frame (public/logo.svg,
 * from its corners) but square: its three layers in line, where the icon
 * turns its top layer a little. The top, the front on the left and the
 * right side on the right, in the app's colours. `height` is the drawing's;
 * its width follows the icon's.
 */
function Cube({ stickers, height }: { stickers: string; height: number }) {
  const [top, front, side] = [stickers.slice(0, 9), stickers.slice(9, 18), stickers.slice(18, 27)];
  // The icon's lower layers' corners, a layer's height above its middle layer's top: the top's near, left, right and back corners.
  const layer = 69.05;
  const near: Point = [235, 286.7 - layer];
  const left: Point = [96.8, 212.9 - layer];
  const right: Point = [415.2, 230.1 - layer];
  const back: Point = [277, 156.2 - layer];
  const down = [0, layer * 3] as const;
  const faces = [
    facePaths(left, minus(near, left), down, front),
    facePaths(near, minus(right, near), down, side),
    // U row by row from the back, left to right.
    facePaths(back, minus(right, back), minus(left, back), top),
  ];
  return (
    <svg width={u(height * (LOGO_VIEW.w / LOGO_VIEW.h))} height={u(height)} viewBox={`${LOGO_VIEW.x} ${LOGO_VIEW.y} ${LOGO_VIEW.w} ${LOGO_VIEW.h}`}>
      {faces.map((face, i) => <path key={`b${i}`} d={face.body} fill={T.cubeBody} stroke={T.cubeBody} strokeWidth="12" strokeLinejoin="round" />)}
      {faces.flatMap((face, i) => face.stickers.map((s, j) => <path key={`s${i}-${j}`} d={s.d} fill={s.fill} stroke={s.fill} strokeWidth={STICKER_ROUND} strokeLinejoin="round" />))}
    </svg>
  );
}

/** The scramble's title and icon, as wide as they take beside the moves (the band of a solve with no stages). */
const BAND_TITLE = 104;
const BAND_LINE = 24;
const PAD = 24;
const COLUMN_GAP = 12;
/** The left column's width; the stages' table takes the rest. */
const LEFT = 264;
const CUBE_HEIGHT = 176;
/** The foot's height: the logo's, and a little room over it. */
const FOOTER = 8 + 28;
/** The stages' names' width (a longer name, Layer 1, takes what it needs), and the gap between the table's columns. */
const NAME_WIDTH = 46;
const GAP = 8;
/** The width the card's parts can take, inside its padding. */
const INNER = 720 - PAD * 2;

/** The scramble's size and lines across `width`: one line from 16 down to 14 where it fits, else two at the largest that fits them. */
function scrambleFit(scramble: string, width: number): { size: number; lines: number } {
  const per = (size: number) => Math.floor(width / ((MONO_ADVANCE + 0.025) * size));
  for (let size = 16; size >= 14; size -= 0.5) if (scramble.length <= per(size)) return { size, lines: 1 };
  for (let size = 16; size >= 12; size -= 0.5) if (lineCount(scramble, per(size)) <= 2) return { size, lines: 2 };
  return { size: 12, lines: lineCount(scramble, per(12)) };
}

/** The scramble's moves at `fit`'s size, on one line where they fit. */
function Moves({ scramble, fit, grow }: { scramble: string; fit: { size: number; lines: number }; grow?: boolean }) {
  return (
    <div style={{ display: 'flex', ...(grow ? { flex: 1 } : { width: '100%', height: u(fit.lines * BAND_LINE) }), justifyContent: 'center', textAlign: 'center', ...(fit.lines > 1 ? { textWrap: 'balance' as const } : {}), whiteSpace: fit.lines > 1 ? 'normal' : 'nowrap', fontFamily: MONO, fontWeight: 600, fontSize: u(fit.size), lineHeight: `${u(BAND_LINE)}px`, letterSpacing: '0.025em', color: T[50] }}>
      {scramble}
    </div>
  );
}

/** The Scramble panel across the top, its title over the moves; its height in the card's units with it. */
const scrambleFitPanel = (scramble: string) => scrambleFit(scramble, INNER - 34);
const scramblePanelHeight = (scramble: string) => 34 + 32 + scrambleFitPanel(scramble).lines * BAND_LINE;

function PanelBox({ title, icon, children, grow }: { title: string; icon: ReactNode; children: ReactNode; grow?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', flexGrow: grow ? 1 : 0, borderRadius: u(16), border: rule(), padding: u(16), backgroundColor: T.panel }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: u(6), padding: `0 ${u(4)}px`, marginBottom: u(12), height: u(20), fontFamily: SANS, fontWeight: 600, fontSize: u(14), color: T[300] }}>
        {icon}
        <span>{title}</span>
      </div>
      {children}
    </div>
  );
}

/** The figures two to a row, for a narrow column. */
function FigureGrid({ payload, text, width }: { payload: SharePayload; text: Text; width: number }) {
  const figures: [string, ReactNode][] = [];
  if (payload.moves !== null) figures.push([text['solve.moves'], String(payload.moves)]);
  if (payload.tps !== null) figures.push(['TPS', payload.tps.toFixed(2)]);
  if (payload.inspectionMs !== null) figures.push([text['solve.inspection'], formatInspection(payload.inspectionMs)]);
  if (payload.cross) figures.push([text['solve.stage.cross'], <div key="c" style={{ display: 'flex', margin: `${u(4)}px 0` }}><ColourMark colours={[payload.cross]} size={14} /></div>]);
  if (figures.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', width: u(width), rowGap: u(14) }}>
      {figures.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '50%' }}>
          <div style={{ display: 'flex', justifyContent: 'center', width: '86%', borderBottom: rule(), paddingBottom: u(4), fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: T[400] }}>
            {label}
          </div>
          <div style={{ display: 'flex', height: u(30), alignItems: 'center', paddingTop: u(6), fontFamily: MONO, fontWeight: 600, fontSize: u(16), color: T[50] }}>
            {value}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The stages as a narrow table: the name (a pair's slot colours under it), its case, then the figures close by; the moves under them, wrapped. */
function NarrowStages({ payload, text, width, height }: { payload: SharePayload; text: Text; width: number; height: number }) {
  const stages = payload.stages;
  const cells = (stage: ShareStage) => [
    formatStageTime(stage.ms), String(stage.moves), stage.tps === null ? '-' : stage.tps.toFixed(2),
    formatStageTime(stage.recognitionMs), formatStageTime(stage.executionMs),
  ];
  const heads = [text['solve.time'], text['solve.moves'], 'TPS', text['solve.stage.recognition'], text['solve.stage.execution']];
  const widths = heads.map((head, i) => Math.max(head.length * 11 * 0.6, ...stages.filter((s) => !s.skipped).map((s) => cells(s)[i].length * (i === 0 ? 14 : 12) * MONO_ADVANCE)));
  const inner = width - 34;
  // The moves' size: the largest whose lines all fit the panel's height.
  const fixed = 34 + 32 + 18 + 22;
  const note = [13, 12, 11, 10].find((size) => fixed + stages.reduce((sum, s) => {
    const lines = !s.skipped && s.notation ? lineCount(s.notation, Math.floor(inner / (size * MONO_ADVANCE))) : 0;
    return sum + 1 + 8 + 20 + (lines ? 2 + lines * size * 1.3 : 0);
  }, 0) <= height) ?? 10;
  // The moves centred under their wider name, as the app's table does: right-aligned, a one or two digit count sat a gap from the TPS beside it and read as one figure.
  const columns = (values: ReactNode[], styles: (i: number) => object) => values.map((value, i) => (
    <div key={i} style={{ display: 'flex', justifyContent: i === 1 ? 'center' : 'flex-end', width: u(widths[i]), marginLeft: u(GAP), ...styles(i) }}>{value}</div>
  ));
  const total = stages.reduce((sum, s) => sum + (s.skipped ? 0 : s.ms), 0);
  return (
    <PanelBox title={text['solve.stage.section']} icon={STAGES_ICON} grow>
      <div style={{ display: 'flex', width: '100%', height: u(6), gap: u(2), marginBottom: u(12), borderRadius: u(3), overflow: 'hidden' }}>
        {stages.filter((s) => !s.skipped && s.ms > 0).map((s) => (
          <div key={s.stage} style={{ display: 'flex', height: '100%', flexGrow: s.ms / total, flexBasis: 0, minWidth: u(2), backgroundColor: STAGE_COLOUR[s.stage] }} />
        ))}
      </div>
      <div style={{ display: 'flex', margin: `0 ${u(-8)}px`, padding: `0 ${u(8)}px ${u(4)}px`, borderBottom: rule(), fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: T[400] }}>
        <div style={{ display: 'flex', flex: 1 }} />
        {columns(heads, (i) => (i === 0 ? { color: T[100] } : {}))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        {stages.map((stage, row) => {
          const tone = stage.skipped ? T[500] : T[100];
          return (
            <div key={stage.stage} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, margin: `0 ${u(-8)}px`, padding: `${u(4)}px ${u(8)}px`, borderTop: row > 0 ? rule() : 'none', color: tone }}>
              {/* The stage's colour in the row's margin, down its every line (its moves' too), as the app's table draws it; one line, as tall as its name. */}
              <div style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
              <div style={{ display: 'flex', position: 'absolute', left: u(-8), width: u(4), borderRadius: u(2), backgroundColor: STAGE_COLOUR[stage.stage], opacity: stage.skipped ? 0.3 : 1,
                ...(!stage.skipped && stage.notation ? { top: 0, bottom: 0 } : { top: u(3), height: u(14) }) }} />
              <div style={{ display: 'flex', alignItems: 'center', height: u(20) }}>
                <div style={{ display: 'flex', width: u(2), flexShrink: 0 }} />
                <div style={{ display: 'flex', minWidth: u(NAME_WIDTH), flexShrink: 0, whiteSpace: 'nowrap', fontFamily: SANS, fontWeight: 500, fontSize: u(14) }}>
                  {slotOf(stage) ? (
                    // A pair's slot as a line under its name, as the app's table draws it.
                    <div style={{ display: 'flex', position: 'relative' }}>
                      {text[STAGE_LABEL[stage.stage]]}
                      <SlotLine colours={slotOf(stage)!} />
                    </div>
                  ) : text[STAGE_LABEL[stage.stage]]}
                </div>
                <div style={{ display: 'flex', flex: 1, alignItems: 'center' }}>
                  {!stage.skipped && stage.case && (
                    <div style={{ display: 'flex', alignItems: 'center', height: u(18), padding: `0 ${u(5)}px`, borderRadius: u(4), backgroundColor: T.chip, color: T[200], fontFamily: SANS, fontWeight: 500, fontSize: u(10) }}>
                      {stage.case}
                    </div>
                  )}
                </div>
                {stage.skipped ? (
                  <div style={{ display: 'flex', width: u(widths.reduce((a, b) => a + b + GAP, 0)) }}>
                    <div style={{ display: 'flex', alignItems: 'center', height: u(18), padding: `0 ${u(6)}px`, marginLeft: u(GAP), border: `${u(1)}px solid ${T[700]}`, borderRadius: u(4), fontFamily: SANS, fontWeight: 600, fontSize: u(10), letterSpacing: '0.05em', color: T[400] }}>
                      {text['solve.stage.skip'].toUpperCase()}
                    </div>
                  </div>
                ) : columns(cells(stage), (i) => (i === 0
                  ? { fontFamily: MONO, fontWeight: 600, fontSize: u(14), color: T[100] }
                  : { fontFamily: MONO, fontSize: u(12), color: T[400] }))}
              </div>
              {!stage.skipped && stage.notation && (
                <div style={{ display: 'flex', flexWrap: 'wrap', paddingTop: u(2), fontFamily: MONO, fontSize: u(note), lineHeight: `${u(note * 1.3)}px`, color: T[400] }}>
                  {stage.notation}
                </div>
              )}
              </div>
            </div>
          );
        })}
      </div>
    </PanelBox>
  );
}

/** The logo and the site together at the foot, a rule between them. */
function Footer({ logo }: { logo: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: u(16), height: u(28), marginTop: u(8) }}>
      <Brand logo={logo} />
      <div style={{ display: 'flex', width: u(1), height: u(20), backgroundColor: T[700] }} />
      <span style={{ fontFamily: MONO, fontWeight: 500, fontSize: u(14), color: T[400] }}>{SITE}</span>
    </div>
  );
}

/** A solve with stages: the scramble across the top; under it the cube, the time and its figures on the left, the stages on the right. */
function StagedCard({ payload, text }: { payload: SharePayload; text: Text }) {
  const right = INNER - COLUMN_GAP - LEFT;
  const body = cardHeight(payload) - PAD * 2 - FOOTER - 12 - scramblePanelHeight(payload.scramble) - 12;
  const spring = <div style={{ display: 'flex', flex: 1 }} />;
  // Satori draws a fragment as a row, so the parts are in a column of their own.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, width: '100%', gap: u(12) }}>
      <PanelBox title={text['solve.scramble.section']} icon={SCRAMBLE_ICON}>
        <Moves scramble={payload.scramble} fit={scrambleFitPanel(payload.scramble)} />
      </PanelBox>
      <div style={{ display: 'flex', gap: u(COLUMN_GAP), height: u(body) }}>
        {/* The cube, then the time with its figures, spaced evenly. */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: u(LEFT), height: '100%', gap: u(12) }}>
          {spring}
          {payload.cube ? <Cube stickers={payload.cube} height={CUBE_HEIGHT} /> : <div style={{ display: 'flex', width: u(CUBE_HEIGHT * (LOGO_VIEW.w / LOGO_VIEW.h)), height: u(CUBE_HEIGHT) }} />}
          {spring}
          {/* A DNF a size smaller, as its time goes under it. */}
          <Time payload={payload} size={Math.min(payload.penalty === 'dnf' ? 72 : 96, (LEFT - 16) / timeWidth(payload))} />
          <FigureGrid payload={payload} text={text} width={LEFT} />
          {spring}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', width: u(right), height: '100%' }}>
          <NarrowStages payload={payload} text={text} width={right} height={body} />
        </div>
      </div>
    </div>
  );
}

/** A solve with no stages: the scramble across the top, its title beside the moves; the cube beside the time and its figures under it. */
function HandCard({ payload, text }: { payload: SharePayload; text: Text }) {
  const fit = scrambleFit(payload.scramble, INNER - 34 - BAND_TITLE);
  const spring = <div style={{ display: 'flex', flex: 1 }} />;
  // Satori draws a fragment as a row, so the parts are in a column of their own.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, width: '100%', gap: u(12) }}>
      <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: u(20 + fit.lines * BAND_LINE), borderRadius: u(16), border: rule(), padding: `0 ${u(16)}px 0 ${u(20)}px`, backgroundColor: T.panel }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: u(6), width: u(BAND_TITLE), flexShrink: 0, fontFamily: SANS, fontWeight: 600, fontSize: u(14), color: T[300] }}>
          {SCRAMBLE_ICON}
          <span>{text['solve.scramble.section']}</span>
        </div>
        <Moves scramble={payload.scramble} fit={fit} grow />
      </div>
      {spring}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: u(36), width: '100%' }}>
        {payload.cube && <Cube stickers={payload.cube} height={220} />}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(24) }}>
          <Time payload={payload} size={Math.min(payload.penalty === 'dnf' ? 96 : 120, (payload.cube ? 380 : 600) / timeWidth(payload))} />
          <Figures payload={payload} text={text} width={380} />
        </div>
      </div>
      {spring}
    </div>
  );
}

/**
 * The stages' times, the four pairs as one F2L (the two layers as one LBL
 * or M2L, by the one made first): a band in the stages' colours, each part
 * as long as its time, its name and time under it.
 */
function StageBand({ payload, text, width }: { payload: SharePayload; text: Text; width: number }) {
  const groups: { key: string; label: string; colour: string; ms: number }[] = [];
  for (const stage of payload.stages) {
    const pair = stage.stage.startsWith('f2l') || stage.stage.startsWith('layer');
    const last = groups[groups.length - 1];
    const ms = stage.skipped ? 0 : stage.ms;
    const joined = stage.stage === 'layer1' ? text['solve.stage.lbl'] : stage.stage === 'layer2' ? text['solve.stage.m2l'] : 'F2L';
    if (pair && last?.key === 'f2l') last.ms += ms;
    else groups.push({ key: pair ? 'f2l' : stage.stage, label: pair ? joined : text[STAGE_LABEL[stage.stage]], colour: STAGE_COLOUR[stage.stage], ms });
  }
  const total = groups.reduce((sum, g) => sum + g.ms, 0);
  if (groups.length < 2 || total <= 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: u(width), gap: u(6) }}>
      <div style={{ display: 'flex', width: '100%', height: u(6), gap: u(2), borderRadius: u(3), overflow: 'hidden' }}>
        {groups.filter((g) => g.ms > 0).map((g) => (
          <div key={g.key} style={{ display: 'flex', height: '100%', flexGrow: g.ms / total, flexBasis: 0, minWidth: u(2), backgroundColor: g.colour }} />
        ))}
      </div>
      <div style={{ display: 'flex', width: '100%' }}>
        {groups.map((g) => (
          <div key={g.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1 }}>
            <span style={{ fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: T[400] }}>{g.label}</span>
            <span style={{ fontFamily: MONO, fontWeight: 600, fontSize: u(14), color: g.ms > 0 ? T[100] : T[500] }}>{g.ms > 0 ? formatStageTime(g.ms) : '-'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A share link's card: the scramble across the top as a solve with no stages has it; the cube beside the time, its figures and the stages' band. */
function LinkCard({ payload, text, inner }: { payload: SharePayload; text: Text; inner: number }) {
  const fit = scrambleFit(payload.scramble, inner - 34 - BAND_TITLE);
  const spring = <div style={{ display: 'flex', flex: 1 }} />;
  const right = 400;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, width: '100%', gap: u(12) }}>
      <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: u(20 + fit.lines * BAND_LINE), borderRadius: u(16), border: rule(), padding: `0 ${u(16)}px 0 ${u(20)}px`, backgroundColor: T.panel }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: u(6), width: u(BAND_TITLE), flexShrink: 0, fontFamily: SANS, fontWeight: 600, fontSize: u(14), color: T[300] }}>
          {SCRAMBLE_ICON}
          <span>{text['solve.scramble.section']}</span>
        </div>
        <Moves scramble={payload.scramble} fit={fit} grow />
      </div>
      {spring}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: u(48), width: '100%' }}>
        {payload.cube && <Cube stickers={payload.cube} height={fit.lines > 1 ? 168 : 192} />}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(18) }}>
          <Time payload={payload} size={Math.min(payload.penalty === 'dnf' ? 80 : 104, right / timeWidth(payload))} />
          <Figures payload={payload} text={text} width={right} />
          <StageBand payload={payload} text={text} width={right} />
        </div>
      </div>
      {spring}
    </div>
  );
}


// --- A practice attempt

const PRACTICE_COLOUR: Record<PracticeSharePayload['practice'], string> = { pll: STAGE_COLOUR.pll, oll: STAGE_COLOUR.oll, f2l: STAGE_COLOUR.f2l1 };
const AMBER = '#f59e0b';
const ALGORITHM_ICON = <Icon size={16}><path d="M4 7h16M4 12h16M4 17h10" /></Icon>;

/** The last layer from above, as a case's list draws it: U, each side's top row a thin strip beside it. */
function LastLayer({ figure, size }: { figure: string; size: number }) {
  const cell = size / 5.6;
  const strip = cell * 0.55;
  const gap = cell * 0.11;
  const top = figure.slice(0, 9);
  const [front, right, back, left] = [0, 1, 2, 3].map((i) => figure.slice(9 + i * 3, 12 + i * 3));
  const o = strip + gap * 2;
  const rect = (x: number, y: number, w: number, h: number, letter: string, k: string) => (
    <rect key={k} x={x} y={y} width={w} height={h} rx={cell * 0.15} fill={stickerFill(letter)} />
  );
  const side = 3 * cell + 2 * gap;
  if (T === LIGHT) {
    // In the light theme the strips sit on a cross of body with one rim all round, as the lists draw it (lib/ll-strip-ledge.ts).
    const ledge = stripLedge({ length: side / 2, rim: gap * LEDGE_RIM_OF_GAP, strip, stripRadius: cell * 0.15 });
    const half = ledge.extent;
    const at = (i: number) => -side / 2 + i * (cell + gap);
    const [near, far] = [ledge.inner, ledge.inner + strip];
    return (
      <svg width={u(size)} height={u(size)} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}>
        <path d={ledge.path} fill={T.cubeBody} />
        {[...top].map((l, i) => rect(at(i % 3), at(Math.floor(i / 3)), cell, cell, l, `u${i}`))}
        {/* Each side's row as seen facing it: back read right to left from above, left from the back down, front left to right, right from the front up. */}
        {[...back].map((l, i) => rect(at(2 - i), -far, cell, strip, l, `b${i}`))}
        {[...front].map((l, i) => rect(at(i), near, cell, strip, l, `f${i}`))}
        {[...left].map((l, i) => rect(-far, at(i), strip, cell, l, `l${i}`))}
        {[...right].map((l, i) => rect(near, at(2 - i), strip, cell, l, `r${i}`))}
      </svg>
    );
  }
  // In the dark theme the strips float a gap off the body on every side.
  const far = o + side + gap * 2;
  return (
    <svg width={u(size)} height={u(size)} viewBox={`0 0 ${side + o * 2} ${side + o * 2}`}>
      <rect x={o - gap} y={o - gap} width={side + gap * 2} height={side + gap * 2} rx={cell * 0.2} fill={T.cubeBody} />
      {[...top].map((l, i) => rect(o + (i % 3) * (cell + gap), o + Math.floor(i / 3) * (cell + gap), cell, cell, l, `u${i}`))}
      {/* Each side's row as seen facing it: back read right to left from above, left from the back down, front left to right, right from the front up. */}
      {[...back].map((l, i) => rect(o + (2 - i) * (cell + gap), 0, cell, strip, l, `b${i}`))}
      {[...front].map((l, i) => rect(o + i * (cell + gap), far, cell, strip, l, `f${i}`))}
      {[...left].map((l, i) => rect(0, o + i * (cell + gap), strip, cell, l, `l${i}`))}
      {[...right].map((l, i) => rect(far, o + (2 - i) * (cell + gap), strip, cell, l, `r${i}`))}
    </svg>
  );
}

function CaseFigure({ payload, size }: { payload: PracticeSharePayload; size: number }) {
  return payload.practice === 'f2l' ? <Cube stickers={payload.figure} height={size} /> : <LastLayer figure={payload.figure} size={size} />;
}

/** The case's name as the app's badge: a quiet fill. */
function NameBadge({ name, size }: { name: string; size: number }) {
  return (
    <div style={{ display: 'flex', alignSelf: 'flex-start', padding: `${u(2)}px ${u(8)}px`, borderRadius: u(5), backgroundColor: T.chip, fontFamily: SANS, fontWeight: 500, fontSize: u(size), color: T[200] }}>
      {name}
    </div>
  );
}

/** Moves, TPS and Recog, as the result's figures. */
function PracticeFigures({ payload, text, width }: { payload: PracticeSharePayload; text: Text; width: number }) {
  const figures: [string, string][] = [];
  if (payload.moves !== null) figures.push([text['solve.moves'], String(payload.moves)]);
  if (payload.tps !== null) figures.push(['TPS', payload.tps.toFixed(2)]);
  if (payload.recognitionMs !== null) figures.push([text['trainer.cube.recognition'], formatTimerTime(payload.recognitionMs)]);
  if (figures.length === 0) return null;
  return (
    <div style={{ display: 'flex', width: u(width) }}>
      {figures.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'center', width: '100%', borderBottom: `${u(1)}px solid ${T[800]}`, padding: `0 ${u(4)}px ${u(4)}px`, fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: T[400] }}>{label}</div>
          <div style={{ display: 'flex', height: u(30), alignItems: 'center', paddingTop: u(6), fontFamily: MONO, fontWeight: 600, fontSize: u(16), color: T[50] }}>{value}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * The moves made, as the result's timeline: a stretch each, of one width,
 * its notation over a bar in the case's colour (amber when not in the
 * algorithm), a gap before a pause, and with a smart cube a thin line
 * under it as dark as the move was long; in rows as even as they can be
 * where they do not fit one.
 */
function MoveStrip({ payload, width, size = 13 }: { payload: PracticeSharePayload; width: number; size?: number }) {
  const { sequence } = payload;
  if (sequence.length === 0) return null;
  const need = Math.max(...sequence.map((m) => m.move.length)) * MONO_ADVANCE * size + 6;
  let per = sequence.length;
  for (let rows = 1; rows <= sequence.length; rows++) {
    per = Math.ceil(sequence.length / rows);
    if (per * need + (per - 1) * 2 <= width) break;
  }
  const rows: number[][] = [];
  for (let from = 0; from < sequence.length; from += per) rows.push(Array.from({ length: Math.min(per, sequence.length - from) }, (_, k) => from + k));
  const colour = PRACTICE_COLOUR[payload.practice];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: u(width), gap: u(6) }}>
      {rows.map((row, r) => (
        <div key={r} style={{ display: 'flex', width: '100%' }}>
          {row.map((i, k) => {
            const m = sequence[i];
            const gap = k === 0 ? 0 : m.pause === 2 ? 10 : m.pause === 1 ? 6 : 2;
            return (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexGrow: 1, flexBasis: 0, minWidth: 0, marginLeft: u(gap) }}>
                <span style={{ fontFamily: MONO, fontWeight: 500, fontSize: u(size), color: m.extra ? AMBER : T[200] }}>{m.move}</span>
                <div style={{ display: 'flex', width: '100%', height: u(5), marginTop: u(4), borderRadius: u(3), backgroundColor: m.extra ? AMBER : colour }} />
                {m.shade !== null && <div style={{ display: 'flex', width: '100%', height: u(2), marginTop: u(3), borderRadius: u(1), backgroundColor: T[400], opacity: 0.1 + 0.8 * m.shade }} />}
              </div>
            );
          })}
          {/* A shorter last row keeps the stretches as wide as those above. */}
          {Array.from({ length: per - row.length }, (_, k) => <div key={`r${k}`} style={{ display: 'flex', flexGrow: 1, flexBasis: 0, marginLeft: u(2) }} />)}
        </div>
      ))}
    </div>
  );
}

/** Card units per px of the screen's timeline: its words a little larger, as the strip's are. */
const RUN_SCALE = 1.1;

/**
 * A smart cube's attempt as the result's timeline draws it (PracticeRuns):
 * the moves in runs between their pauses on a band in proportion to time,
 * the pace as a faint area over it (a round pace or two marked), each run's moves over its block (every
 * other run's under the band when they cannot share the row), each pause's
 * time in its gap where there is room. Null when the moves have no times.
 */
function runStrip(payload: PracticeSharePayload, width: number): ReactElement | null {
  const { sequence } = payload;
  if (sequence.length < 2 || sequence.some((m) => m.at === null)) return null;
  const moves: RunMove[] = sequence.map((m, i) => ({ move: m.move, t: m.at!, dt: i === 0 ? 0 : m.at! - sequence[i - 1].at! }));
  const scale = runScale(moves);
  const runs = movesInRuns(moves, scale);
  const words = (run: Run) => moves.slice(run.from, run.to + 1).map((m) => m.move);
  const measure = (run: Run, text: RunText) => {
    const list = words(run);
    const size = text.size * RUN_SCALE;
    return list.join(' ').length * MONO_ADVANCE * size + (list.length - 1) * text.spacing * size;
  };
  const { text, placed } = placeRuns(runs, width, scale, measure);
  if (!placed) return null;
  const size = text.size * RUN_SCALE;
  const line = size * 1.35;
  const areaTop = line + 6;
  const areaHeight = 34;
  const bandTop = areaTop + areaHeight + 6;
  const below = placed.some((p) => p.below);
  const belowTop = bandTop + 12;
  const height = below ? belowTop + line : bandTop + 12;
  const x = (ms: number) => scale.share(ms) * width;
  const paced = paceLine(moves, scale, width, areaHeight, 4);
  const pace = smoothPath(paced.points, 0, areaHeight);
  const tickSize = 9 * RUN_SCALE;
  const colour = PRACTICE_COLOUR[payload.practice];
  const timeSize = 10 * RUN_SCALE;
  return (
    <div style={{ display: 'flex', position: 'relative', width: u(width), height: u(height) }}>
      <svg width={u(width)} height={u(areaHeight)} viewBox={`0 0 ${width} ${areaHeight}`} style={{ position: 'absolute', left: 0, top: u(areaTop) }}>
        <path d={`${pace} L${width},${areaHeight} L0,${areaHeight} Z`} fill={T[400]} fillOpacity={0.1} />
        <path d={pace} fill="none" stroke={T[400]} strokeOpacity={0.5} strokeWidth={1} />
        {paced.ticks.map((tick) => (
          <line key={tick.tps} x1={0} x2={width} y1={tick.y} y2={tick.y} stroke={T[400]} strokeOpacity={0.4} strokeWidth={1} strokeDasharray="2 3" />
        ))}
      </svg>
      {/* A round pace or two, named at the right under its guide, the highest with its unit. */}
      {paced.ticks.map((tick, k) => (
        <span key={`t${tick.tps}`} style={{ position: 'absolute', right: 0, top: u(areaTop + tick.y + 1.5), fontFamily: MONO, fontSize: u(tickSize), lineHeight: 1, color: T[400] }}>
          {k === paced.ticks.length - 1 ? `${tick.tps} TPS` : String(tick.tps)}
        </span>
      ))}
      {runs.map((run) => (
        <div key={`b${run.from}`} style={{ display: 'flex', position: 'absolute', top: u(bandTop), left: u(x(run.start)), width: u(Math.max(3, x(run.end) - x(run.start) - 1)), height: u(6), borderRadius: u(3), backgroundColor: colour }} />
      ))}
      {runs.slice(1).map((run, k) => {
        const from = x(runs[k].end);
        const to = x(run.start);
        const label = formatStageTime(moves[run.from].dt);
        const w = label.length * MONO_ADVANCE * timeSize;
        if (w + 6 > to - from) return null;
        return <span key={`g${run.from}`} style={{ position: 'absolute', top: u(bandTop - 4), left: u((from + to) / 2 - w / 2), fontFamily: MONO, fontSize: u(timeSize), color: T[400] }}>{label}</span>;
      })}
      {/* Under the band, a thin line from a run's block to its words, where the two meet. */}
      {placed.filter((run) => run.below).map((run) => (
        <div key={`l${run.from}`} style={{ display: 'flex', position: 'absolute', left: u((Math.max(x(run.start), run.left) + Math.min(x(run.end), run.left + run.width)) / 2), top: u(bandTop + 7), width: u(1), height: u(belowTop - bandTop - 6), backgroundColor: T[600] }} />
      ))}
      {placed.map((run) => (
        <div key={`w${run.from}`} style={{ display: 'flex', position: 'absolute', left: u(run.left), top: u(run.below ? belowTop : 0), fontFamily: MONO, fontSize: u(size), lineHeight: 1.35 }}>
          {words(run).map((move, k) => (
            <span key={k} style={{ marginLeft: k === 0 ? 0 : u((MONO_ADVANCE + text.spacing) * size), color: sequence[run.from + k].extra ? AMBER : T[200] }}>{move}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The moves made: in proportion to time with a smart cube's times, else in even stretches. */
function MovesMade({ payload, width, size }: { payload: PracticeSharePayload; width: number; size?: number }) {
  return runStrip(payload, width) ?? <MoveStrip payload={payload} width={width} size={size} />;
}

/** A practice attempt: the case, its name and the algorithm in a panel across the top; the time and its figures; the moves made. */
function PracticeCard({ payload, text }: { payload: PracticeSharePayload; text: Text }) {
  const spring = <div style={{ display: 'flex', flex: 1 }} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, width: '100%', gap: u(12) }}>
      <PanelBox title={text['practice.result.algorithm']} icon={ALGORITHM_ICON}>
        <div style={{ display: 'flex', alignItems: 'center', gap: u(14), padding: `0 ${u(4)}px` }}>
          <CaseFigure payload={payload} size={64} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: u(6), flex: 1, minWidth: 0 }}>
            <NameBadge name={payload.name} size={13} />
            <span style={{ fontFamily: MONO, fontSize: u(scrambleFit(payload.algorithm, INNER - 120).size), lineHeight: 1.4, color: T[300] }}>{payload.algorithm}</span>
          </div>
        </div>
      </PanelBox>
      {spring}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: u(40), width: '100%' }}>
        <PracticeTime payload={payload} size={84} width={300} />
        <PracticeFigures payload={payload} text={text} width={300} />
      </div>
      {spring}
      <MovesMade payload={payload} width={INNER} />
      {spring}
    </div>
  );
}

function PracticeTime({ payload, size, width }: { payload: PracticeSharePayload; size: number; width: number }) {
  const solveLike = { ms: payload.ms, penalty: null, pb: payload.pb } as SharePayload;
  return <Time payload={solveLike} size={Math.min(size, width / timeWidth(solveLike))} />;
}

/** A practice attempt's link card: the case large on the left with its name and algorithm; the time, its figures and the moves made on the right. */
function PracticeLinkCard({ payload, text, inner }: { payload: PracticeSharePayload; text: Text; inner: number }) {
  const left = 220;
  const right = inner - left - 36;
  const spring = <div style={{ display: 'flex', flex: 1 }} />;
  return (
    <div style={{ display: 'flex', alignItems: 'center', flex: 1, width: '100%', gap: u(36) }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: u(left), gap: u(14) }}>
        <CaseFigure payload={payload} size={150} />
        <NameBadge name={payload.name} size={15} />
        <span style={{ display: 'flex', textAlign: 'center', fontFamily: MONO, fontSize: u(13), lineHeight: 1.4, color: T[300] }}>{payload.algorithm}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: u(right), height: '100%', gap: u(16) }}>
        {spring}
        <PracticeTime payload={payload} size={96} width={right} />
        <PracticeFigures payload={payload} text={text} width={Math.min(right, 400)} />
        {spring}
        <MovesMade payload={payload} width={right} size={12} />
        {spring}
      </div>
    </div>
  );
}

/** The six sticker colours as rgba at `a`, for the backdrop's faint washes. */
function sticker(colour: CubeColour, a: number) {
  const hex = STICKER_COLOURS[colour].replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a})`;
}

/**
 * The two looks, one design: the card with its corners rounded and a soft
 * shadow, on the cube's
 * colours washed faintly into the backdrop's corners. Dark, a graphite card
 * in a room lit by them; light, a white card on paper barely tinted.
 */
const LOOKS = {
  dark: {
    palette: DARK, wash: 1, backdrop: '#0d0d10',
    border: 'rgba(255,255,255,0.09)', shadow: '0 40px 80px rgba(0,0,0,0.55), 0 10px 24px rgba(0,0,0,0.35)',
  },
  light: {
    palette: LIGHT, wash: 0.55, backdrop: '#f3f3f5',
    border: 'rgba(24,24,27,0.05)', shadow: '0 36px 72px rgba(24,24,27,0.14), 0 8px 20px rgba(24,24,27,0.07)',
  },
} as const;

function backdropWash(wash: number, light: boolean) {
  const at = (colour: CubeColour, where: string, a: number, reach: number) =>
    `radial-gradient(circle at ${where}, ${sticker(colour, a * wash)} 0%, ${sticker(colour, 0)} ${reach}%)`;
  return [
    at('blue', '8% 10%', 0.32, 42), at('red', '92% 8%', 0.26, 40), at('orange', '96% 60%', 0.22, 38),
    at('yellow', '70% 98%', light ? 0.3 : 0.18, 40), at('green', '10% 92%', 0.3, 42),
  ].join(', ');
}

/** The card on its backdrop: the share image's (shareImageSize) or a link's (LINK_IMAGE, `link`). `logo` is public/logo.svg as a data URL. */
function ShareCard({ payload, logo, link = false }: { payload: AnySharePayload; logo: string; link?: boolean }) {
  const look = LOOKS[payload.theme];
  const practice = isPracticePayload(payload) ? payload : null;
  const size = link ? LINK_IMAGE : practice ? PRACTICE_SHARE_IMAGE : shareImageSize(payload as SharePayload);
  const margin = link ? LINK_CARD_MARGIN : CARD_MARGIN;
  const text = shareText(payload.locale);
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', backgroundColor: look.backdrop, backgroundImage: backdropWash(look.wash, payload.theme === 'light') }}>
      <div style={{
        display: 'flex', flexDirection: 'column', position: 'relative', width: size.width - margin * 2, height: size.height - margin * 2,
        gap: u(12), padding: u(PAD), borderRadius: 44, border: `1.5px solid ${look.border}`, boxShadow: look.shadow,
        backgroundColor: T[900], color: T[100], fontFamily: SANS,
      }}>
        {practice ? (link ? <PracticeLinkCard payload={practice} text={text} inner={(size.width - margin * 2) / SCALE - PAD * 2} /> : <PracticeCard payload={practice} text={text} />)
          : link ? <LinkCard payload={payload as SharePayload} text={text} inner={(size.width - margin * 2) / SCALE - PAD * 2} />
            : (payload as SharePayload).stages.length > 0 ? <StagedCard payload={payload as SharePayload} text={text} /> : <HandCard payload={payload as SharePayload} text={text} />}
        <Footer logo={logo} />
      </div>
    </div>
  );
}

/** `node` with every component in it called, leaving only elements Satori draws. */
function expand(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(expand);
  if (!isValidElement(node)) return node;
  const { type, props } = node as ReactElement<{ children?: ReactNode }>;
  if (typeof type === 'function') return expand((type as (p: object) => ReactNode)(props));
  if (props.children === undefined) return node;
  return cloneElement(node as ReactElement<{ children?: ReactNode }>, undefined, expand(props.children));
}

/** The share image's drawing for `payload`, in its theme, ready for Satori. `logo` is public/logo.svg as a data URL. */
export function shareCard(payload: AnySharePayload, logo: string): ReactNode {
  T = LOOKS[payload.theme].palette;
  return expand(<ShareCard payload={payload} logo={logo} />);
}

/** A share link's card (LINK_IMAGE), for its page's Open Graph and X card. */
export function linkCard(payload: AnySharePayload, logo: string): ReactNode {
  T = LOOKS[payload.theme].palette;
  return expand(<ShareCard payload={payload} logo={logo} link />);
}
