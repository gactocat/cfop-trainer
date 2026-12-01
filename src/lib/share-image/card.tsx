// A solve's share image, drawn on the server by Satori (next/og) from the
// payload the app sends (payload.ts): the same on every device. Laid out as
// the result screen draws it, on the app's dark theme, at a fixed size: the
// logo and when it was solved at the top; the cube as scrambled beside the
// time and its figures (a solve timed by hand, with no stages: its time
// larger above a larger cube); the Scramble panel; the Stages panel, each
// stage's figures and, under them, its moves; the site at the foot.
// Satori lays out flexbox only, so the stages' table has columns of fixed
// widths worked out from its figures, and the moves' lines are counted
// (fitStages) so seven stages always fit.

import type { ReactNode } from 'react';
import { TRAINER_CAP, TRAINER_GLYPHS, trainerLayout } from '@/components/BrandName';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { CubeColour } from '@/lib/smart-cube/holding';
import type { CfopStage } from '@/lib/solve/cfop-split';
import { formatInspection, formatStageTime, formatTimerTime, timerParts } from '@/lib/solve/solve-stats';
import { colourOfLetter, SHARE_IMAGE, SITE, type SharePayload, type ShareStage } from './payload';
import { shareText, shareWhen, type ShareTextKey } from './text';

/** The card is laid out in the result screen's CSS pixels, 720 by 900, and drawn 1.5 times as large. */
const SCALE = SHARE_IMAGE.width / 720;
const u = (n: number) => n * SCALE;
const CARD_HEIGHT = SHARE_IMAGE.height / SCALE;

// Tailwind's zinc, as the app's dark theme uses it.
const ZINC = { 50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#9f9fa9', 500: '#71717b', 600: '#52525c', 700: '#3f3f46', 800: '#27272a', 900: '#18181b' };
/** The dark theme's panel inside a card (--surface-inset). */
const PANEL = '#101012';
const SANS = 'Geist';
const MONO = 'Geist Mono';
const TIMER = 'Timer Segments';
/** Geist Mono's advance, and the timer face's, in em. */
const MONO_ADVANCE = 0.6;
const TIMER_ADVANCE = 0.816;

const STAGE_COLOUR: Record<CfopStage, string> = {
  cross: STICKER_COLOURS.blue, f2l1: STICKER_COLOURS.green, f2l2: STICKER_COLOURS.green, f2l3: STICKER_COLOURS.green,
  f2l4: STICKER_COLOURS.green, oll: STICKER_COLOURS.yellow, pll: STICKER_COLOURS.red,
};
const STAGE_LABEL: Record<CfopStage, ShareTextKey> = {
  cross: 'solve.stage.cross', f2l1: 'solve.stage.f2l1', f2l2: 'solve.stage.f2l2', f2l3: 'solve.stage.f2l3',
  f2l4: 'solve.stage.f2l4', oll: 'solve.stage.oll', pll: 'solve.stage.pll',
};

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
    <svg width={u(size)} height={u(size)} viewBox="0 0 24 24" fill="none" stroke={ZINC[400]} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
const CUBE_ICON = <Icon size={14}><path d="M12 2 21 7v10l-9 5-9-5V7z" /><path d="M3 7l9 5 9-5M12 12v10" /></Icon>;
const STOPWATCH_ICON = <Icon size={14}><circle cx="12" cy="13.5" r="7.5" /><path d="M12 13.5V10M10 2.5h4M18.5 6.5l1.5-1.5" /></Icon>;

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
        <div style={{ display: 'flex', fontFamily: SANS, fontWeight: 800, fontSize: u(h * 0.82), letterSpacing: '-0.02em', lineHeight: 1, height: u(h * 0.82 * 0.7), alignItems: 'center', color: ZINC[100] }}>
          <span>CF</span><span style={{ color: STICKER_COLOURS.green }}>O</span><span>P</span>
        </div>
        <svg width={u((markHeight * (right - left)) / TRAINER_CAP)} height={u(markHeight)} viewBox={`${left} 0 ${right - left} ${TRAINER_CAP}`} fill={ZINC[400]}>
          {TRAINER_GLYPHS.map((glyph, i) => <path key={i} transform={`translate(${at(i)} 0)`} d={glyph.d} />)}
        </svg>
      </div>
    </div>
  );
}

/** The time in the timer's face, the thousandths a size smaller; a DNF with its time under it. */
function Time({ payload, size }: { payload: SharePayload; size: number }) {
  const { ms, penalty } = payload;
  const digits = penalty === 'dnf' ? <span>DNF</span> : (() => {
    const { whole, fraction } = timerParts(penalty === 'plus2' ? ms + 2000 : ms);
    return (
      <>
        <span>{whole}</span>
        <span style={{ fontSize: u(size * 0.7), marginLeft: u(size * 0.1) }}>{fraction}</span>
        {penalty === 'plus2' && <span style={{ fontSize: u(size * 0.7) }}>+</span>}
      </>
    );
  })();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(4) }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', fontFamily: TIMER, fontWeight: 700, fontSize: u(size), lineHeight: 1, color: ZINC[50] }}>
        {digits}
      </div>
      {penalty === 'dnf' && <span style={{ fontFamily: MONO, fontSize: u(14), color: ZINC[400] }}>({formatTimerTime(ms)})</span>}
    </div>
  );
}

function ColourMark({ colours, size }: { colours: readonly CubeColour[]; size: number }) {
  return (
    <div style={{ display: 'flex', borderRadius: u(3), border: `${u(1)}px solid ${ZINC[600]}`, overflow: 'hidden' }}>
      {colours.map((colour, i) => <div key={i} style={{ width: u(size), height: u(size), backgroundColor: STICKER_COLOURS[colour] }} />)}
    </div>
  );
}

/** Moves, TPS, inspection and the cross's colour, as a row of labels over a rule over their values (Figures). */
function Figures({ payload, text }: { payload: SharePayload; text: Record<ShareTextKey, string> }) {
  const figures: [string, ReactNode][] = [];
  if (payload.moves !== null) figures.push([text['solve.moves'], String(payload.moves)]);
  if (payload.tps !== null) figures.push(['TPS', payload.tps.toFixed(2)]);
  if (payload.inspectionMs !== null) figures.push([text['solve.inspection'], formatInspection(payload.inspectionMs)]);
  if (payload.cross) figures.push([text['solve.stage.cross'], <div key="c" style={{ display: 'flex', margin: `${u(4)}px 0` }}><ColourMark colours={[payload.cross]} size={14} /></div>]);
  if (figures.length === 0) return null;
  return (
    <div style={{ display: 'flex', width: figures.length > 1 ? u(448) : u(88) }}>
      {figures.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'center', width: '100%', borderBottom: `${u(1)}px solid ${ZINC[800]}`, padding: `0 ${u(4)}px ${u(4)}px`, fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: ZINC[400] }}>
            {label}
          </div>
          <div style={{ display: 'flex', height: u(30), alignItems: 'center', paddingTop: u(6), fontFamily: MONO, fontWeight: 600, fontSize: u(16), color: ZINC[50] }}>
            {value}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A face of the cube, the dark body under three rows of stickers, from `origin` along `across` and `down` (a face's edges, in pixels). */
function facePaths(origin: readonly [number, number], across: readonly [number, number], down: readonly [number, number], stickers: string) {
  const at = (a: number, d: number) => `${(origin[0] + across[0] * a + down[0] * d).toFixed(1)},${(origin[1] + across[1] * a + down[1] * d).toFixed(1)}`;
  const quad = (a0: number, d0: number, a1: number, d1: number) => `M${at(a0, d0)}L${at(a1, d0)}L${at(a1, d1)}L${at(a0, d1)}Z`;
  const gap = 0.035;
  return {
    body: quad(0, 0, 1, 1),
    stickers: [...stickers].map((letter, i) => {
      const r = Math.floor(i / 3);
      const c = i % 3;
      return { d: quad(c / 3 + gap, r / 3 + gap, (c + 1) / 3 - gap, (r + 1) / 3 - gap), fill: STICKER_COLOURS[colourOfLetter(letter)] };
    }),
  };
}

/**
 * The scrambled cube, drawn flat as the app's icon draws its cube: the top,
 * the front on the left and the right side on the right, from the icon's
 * own corners (public/logo.svg), its stickers in the app's colours.
 */
function Cube({ stickers, size }: { stickers: string; size: number }) {
  // The icon's corners: the top's near (front right), left, right and back, and its edges' height.
  const near = [235, 286.7] as const;
  const toLeft = [-138.2, -73.8] as const;
  const toBack = [180.2, -56.6] as const;
  const downward = [0, 138.1] as const;
  const left = [near[0] + toLeft[0], near[1] + toLeft[1]] as const;
  const back = [left[0] + toBack[0], left[1] + toBack[1]] as const;
  const faces = [
    // U row by row from the back, left to right.
    facePaths(back, [-toLeft[0], -toLeft[1]], [-toBack[0], -toBack[1]], stickers.slice(0, 9)),
    facePaths(left, [-toLeft[0], -toLeft[1]], downward, stickers.slice(9, 18)),
    facePaths(near, toBack, downward, stickers.slice(18, 27)),
  ];
  const view = { x: 96.8 - 20, y: 156.2 - 20, w: 415.2 - 96.8 + 40, h: near[1] + downward[1] - 156.2 + 40 };
  return (
    <svg width={u(size)} height={u(size)} viewBox={`${view.x} ${view.y - (view.w - view.h) / 2} ${view.w} ${view.w}`}>
      {faces.map((face, i) => <path key={`o${i}`} d={face.body} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="14" strokeLinejoin="round" />)}
      {faces.map((face, i) => <path key={`b${i}`} d={face.body} fill="#0f172a" stroke="#0f172a" strokeWidth="12" strokeLinejoin="round" />)}
      {faces.flatMap((face, i) => face.stickers.map((s, j) => <path key={`s${i}-${j}`} d={s.d} fill={s.fill} stroke={s.fill} strokeWidth="5" strokeLinejoin="round" />))}
    </svg>
  );
}

function Panel({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', borderRadius: u(16), border: `${u(1)}px solid ${ZINC[800]}`, padding: u(16), backgroundColor: PANEL }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: u(6), padding: `0 ${u(4)}px`, marginBottom: u(12), height: u(20), fontFamily: SANS, fontWeight: 600, fontSize: u(14), color: ZINC[300] }}>
        {icon}
        <span>{title}</span>
      </div>
      {children}
    </div>
  );
}

/** How the stages' rows are drawn: the moves' size and line height, and the rows' padding. */
interface RowStyle { note: number; line: number; pad: number }
const ROW_STYLES: readonly RowStyle[] = [{ note: 12, line: 16, pad: 6 }, { note: 11, line: 14, pad: 4 }, { note: 10, line: 12, pad: 2 }];
/** The panels' inner width: the card's less its padding and the panel's. */
const INNER = 720 - 48 - 34;
const SCRAMBLE_SIZE = 16;
const SCRAMBLE_ADVANCE = (MONO_ADVANCE + 0.025) * SCRAMBLE_SIZE;
const scrambleLines = (scramble: string) => lineCount(scramble, Math.floor(INNER / SCRAMBLE_ADVANCE));

/** The heights the card's parts take, so the stages' rows can be fitted to what is left. */
function fitStages(payload: SharePayload, top: number): RowStyle {
  const fixed = 24 + 28 + 12 + top + 12 // padding, header, the time's row
    + 34 + 32 + scrambleLines(payload.scramble) * 24 + 12 // the Scramble panel
    + 34 + 32 + 18 + 22 // the Stages panel's frame, title, bar and head
    + 12 + 20 + 24; // the site, and the padding under it
  const height = (style: RowStyle) => payload.stages.reduce((sum, stage) => {
    const lines = !stage.skipped && stage.notation ? lineCount(stage.notation, Math.floor(INNER / (style.note * MONO_ADVANCE))) : 0;
    return sum + 1 + Math.max(40, style.pad * 2 + 20 + (lines ? 2 + lines * style.line : 0));
  }, 0);
  return ROW_STYLES.find((style) => fixed + height(style) <= CARD_HEIGHT) ?? ROW_STYLES[ROW_STYLES.length - 1];
}

const NAME_WIDTH = 46;
const GAP = 8;

function Stages({ payload, text, style }: { payload: SharePayload; text: Record<ShareTextKey, string>; style: RowStyle }) {
  const stages = payload.stages;
  const cells = (stage: ShareStage) => [
    formatStageTime(stage.ms), String(stage.moves), formatStageTime(stage.recognitionMs), formatStageTime(stage.executionMs),
    stage.tps === null ? '-' : stage.tps.toFixed(2),
  ];
  const heads = [text['solve.time'], text['solve.moves'], text['solve.stage.recognition'], text['solve.stage.execution'], 'TPS'];
  // Each column as wide as its widest figure (the time a size larger) or its head (Geist at 11 px, about 0.6 em a letter).
  const widths = heads.map((head, i) => Math.max(head.length * 11 * 0.6, ...stages.filter((s) => !s.skipped).map((s) => cells(s)[i].length * (i === 0 ? 14 : 12) * MONO_ADVANCE)));
  const rule = `${u(1)}px solid ${ZINC[800]}`;
  const columns = (values: ReactNode[], styles: (i: number) => object) => values.map((value, i) => (
    <div key={i} style={{ display: 'flex', justifyContent: 'flex-end', width: u(widths[i]), marginLeft: u(GAP), ...styles(i) }}>{value}</div>
  ));
  const total = stages.reduce((sum, s) => sum + (s.skipped ? 0 : s.ms), 0);
  return (
    <Panel title={text['solve.stage.section']} icon={STAGES_ICON}>
      {/* Each stage's share of the solve, in its colour. */}
      <div style={{ display: 'flex', width: '100%', height: u(6), gap: u(2), marginBottom: u(12), borderRadius: u(3), overflow: 'hidden' }}>
        {stages.filter((s) => !s.skipped && s.ms > 0).map((s) => (
          <div key={s.stage} style={{ display: 'flex', height: '100%', flexGrow: s.ms / total, flexBasis: 0, minWidth: u(2), backgroundColor: STAGE_COLOUR[s.stage] }} />
        ))}
      </div>
      <div style={{ display: 'flex', margin: `0 ${u(-8)}px`, padding: `0 ${u(8)}px ${u(4)}px`, borderBottom: rule, fontFamily: SANS, fontWeight: 500, fontSize: u(11), color: ZINC[400] }}>
        <div style={{ display: 'flex', flex: 1 }} />
        {columns(heads, (i) => (i === 0 ? { color: ZINC[100] } : {}))}
      </div>
      {stages.map((stage, row) => {
        const tone = stage.skipped ? ZINC[500] : ZINC[100];
        return (
          <div key={stage.stage} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: u(40), margin: `0 ${u(-8)}px`, padding: `${u(style.pad)}px ${u(8)}px`, borderTop: row > 0 ? rule : 'none', color: tone }}>
            <div style={{ display: 'flex', alignItems: 'center', height: u(20) }}>
              <div style={{ display: 'flex', width: u(4), height: u(14), marginLeft: u(-8), marginRight: u(6), borderRadius: u(2), backgroundColor: STAGE_COLOUR[stage.stage], opacity: stage.skipped ? 0.3 : 1 }} />
              <div style={{ display: 'flex', width: u(NAME_WIDTH), fontFamily: SANS, fontWeight: 500, fontSize: u(14) }}>{text[STAGE_LABEL[stage.stage]]}</div>
              <div style={{ display: 'flex', flex: 1, alignItems: 'center', marginLeft: u(GAP) }}>
                {!stage.skipped && stage.case && (
                  <div style={{ display: 'flex', alignItems: 'center', height: u(18), padding: `0 ${u(6)}px`, borderRadius: u(4), backgroundColor: 'rgba(63,63,70,0.6)', color: ZINC[200], fontFamily: SANS, fontWeight: 500, fontSize: u(11) }}>
                    {stage.case}
                  </div>
                )}
                {!stage.skipped && stage.colours.length > 0 && <ColourMark colours={stage.colours} size={14} />}
              </div>
              {stage.skipped ? (
                <div style={{ display: 'flex', width: u(widths.reduce((a, b) => a + b + GAP, 0)) }}>
                  <div style={{ display: 'flex', alignItems: 'center', height: u(18), padding: `0 ${u(6)}px`, marginLeft: u(GAP), border: `${u(1)}px solid ${ZINC[700]}`, borderRadius: u(4), fontFamily: SANS, fontWeight: 600, fontSize: u(10), letterSpacing: '0.05em', color: ZINC[400] }}>
                    {text['solve.stage.skip'].toUpperCase()}
                  </div>
                </div>
              ) : columns(cells(stage), (i) => (i === 0
                ? { fontFamily: MONO, fontWeight: 600, fontSize: u(14), color: ZINC[100] }
                : { fontFamily: MONO, fontSize: u(12), color: ZINC[400] }))}
            </div>
            {!stage.skipped && stage.notation && (
              <div style={{ display: 'flex', paddingTop: u(2), fontFamily: MONO, fontSize: u(style.note), lineHeight: `${u(style.line)}px`, color: ZINC[400] }}>
                {stage.notation}
              </div>
            )}
          </div>
        );
      })}
    </Panel>
  );
}

/** The share image's card, SHARE_IMAGE in pixels. `logo` is public/logo.svg as a data URL. */
export function ShareCard({ payload, logo }: { payload: SharePayload; logo: string }) {
  const text = shareText(payload.locale);
  const staged = payload.stages.length > 0;
  // The time's row: the cube, or the time over its figures, the more so under a DNF's time.
  const style = fitStages(payload, payload.penalty === 'dnf' ? 196 : 176);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', gap: u(12), padding: u(24), backgroundColor: ZINC[900], color: ZINC[100], fontFamily: SANS }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Brand logo={logo} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: u(4), color: ZINC[400] }}>
          <span style={{ fontSize: u(12) }}>{shareWhen(payload.at, payload.locale)}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: u(4), fontSize: u(11) }}>
            {payload.timer === 'cube' ? CUBE_ICON : STOPWATCH_ICON}
            <span>{text[payload.timer === 'cube' ? 'solve.timer.cube' : 'solve.timer.hand']}</span>
          </div>
        </div>
      </div>
      {staged ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: u(24) }}>
          {payload.cube ? <Cube stickers={payload.cube} size={176} /> : <div style={{ display: 'flex', width: u(176), height: u(176) }} />}
          <div style={{ display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center', gap: u(16) }}>
            <Time payload={payload} size={104} />
            <Figures payload={payload} text={text} />
          </div>
        </div>
      ) : (
        // Spaced evenly (Satori has no space-evenly): a spring before, between and after.
        <div style={{ display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ display: 'flex', flex: 1 }} />
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(20), width: '100%' }}>
            <Time payload={payload} size={Math.min(136, 600 / ((payload.penalty === 'dnf' ? 3 : formatTimerTime(payload.ms).length) * TIMER_ADVANCE))} />
            <Figures payload={payload} text={text} />
          </div>
          <div style={{ display: 'flex', flex: 1 }} />
          {payload.cube && <Cube stickers={payload.cube} size={288} />}
          {payload.cube && <div style={{ display: 'flex', flex: 1 }} />}
        </div>
      )}
      <Panel title={text['solve.scramble.section']} icon={SCRAMBLE_ICON}>
        <div style={{ display: 'flex', justifyContent: 'center', textAlign: 'center', textWrap: 'balance', fontFamily: MONO, fontWeight: 600, fontSize: u(SCRAMBLE_SIZE), lineHeight: `${u(24)}px`, letterSpacing: '0.025em', color: ZINC[50] }}>
          {payload.scramble}
        </div>
      </Panel>
      {staged && <Stages payload={payload} text={text} style={style} />}
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'auto', fontFamily: MONO, fontWeight: 500, fontSize: u(14), color: ZINC[400] }}>
        {SITE}
      </div>
    </div>
  );
}
