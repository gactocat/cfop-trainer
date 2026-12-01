import type { ReactNode } from 'react';
import { STICKER_COLOURS } from '@/lib/cube-colors';

// The app's name as drawn beside its icon: CFOP in the app's font (Geist),
// its O the cube's green sticker, and Trainer below it in a wide face, a
// capital T and lower case. Trainer is the outlines of Mona Sans (width 125,
// weight 600) rather than the font, which would be a 98 KB download for
// seven letters; see THIRD_PARTY_NOTICES.md. Screen readers hear "CFOP Trainer".

/** Mona Sans units: 1000 to the em, capitals 729 high. */
const EM = 1000;
export const TRAINER_CAP = 729;
const CAP = TRAINER_CAP;

/**
 * "Trainer" shaped by HarfBuzz (kerning included) at width 125 and weight
 * 600 (scripts/trainer-outline.py): each glyph's pen position and advance,
 * its ink's left and right edges, and its outline with the baseline at y = CAP.
 */
export const TRAINER_GLYPHS: readonly { x: number; advance: number; left: number; right: number; d: string }[] = [
  { x: 0, advance: 610, left: 9, right: 662, d: 'M261 729V105.4H407.6V729ZM9.1 118.9V0H662.4V118.9Z' },
  { x: 610, advance: 386, left: 53, right: 388, d: 'M52.9 729V196.6H181.4L187.1 285.7H192.6Q209.6 241.1 248.7 215.1Q287.9 189 341.9 189Q356 189 367.7 189.9Q379.4 190.7 388.1 192.6V321.1Q377.4 318.3 364.5 317.1Q351.6 315.9 338.9 315.9Q296.4 315.9 264.7 331Q233 346.1 214.9 377.6Q196.7 409 194.6 458.1V729Z' },
  { x: 996, advance: 691, left: 22, right: 639, d: 'M285 738.6Q226 738.6 177.6 719.3Q129.2 700 94.3 663.6Q59.4 627.3 40.6 576.7Q21.9 526.1 21.9 463.1Q21.9 378.3 54.9 316.6Q87.9 254.9 147.4 221.5Q206.9 188.1 284.8 188.1Q338.3 188.1 379 200.7Q419.7 213.3 448.6 235.7Q477.6 258.1 493.3 288.1H499.3L503.6 196.6H638.6V729H496.4V633.9H490.5Q465.6 681.6 409.9 710.1Q354.3 738.6 285 738.6ZM327.3 629.7Q380.1 629.7 418 608.8Q456 587.8 475.9 553.2Q495.9 518.5 495.9 477.3V444.7Q495.9 404 475.9 370.5Q456 337 418 317Q380.1 297 327.3 297Q279 297 242.7 316.2Q206.3 335.4 185.6 372.6Q165 409.7 165 463.1Q165 514.9 185.2 552.4Q205.4 590 241.9 609.9Q278.3 629.7 327.3 629.7Z' },
  { x: 1687, advance: 248, left: 43, right: 206, d: 'M52.9 729V196.6H195V729ZM124.4 126.3Q83.9 126.3 63.6 109Q43.3 91.7 43.3 65Q43.3 34.4 65.6 19.1Q87.9 3.7 124.4 3.7Q165 3.7 185.3 20.5Q205.6 37.3 205.6 65Q205.6 95.1 183.3 110.7Q161 126.3 124.4 126.3Z' },
  { x: 1935, advance: 690, left: 53, right: 640, d: 'M52.9 729V196.6H190.4L195 297.4H202.9Q230.3 244.7 287.1 216.1Q344 187.4 408.4 187.4Q460.1 187.4 502.5 200.4Q544.9 213.4 575.4 242.3Q606 271.1 623 319.1Q640 367 640 436.9V729H497.9V461.7Q497.9 407 483.9 370.3Q470 333.6 439.9 314.9Q409.7 296.3 361 296.3Q311 296.3 273.8 317.8Q236.6 339.3 215.8 376.9Q195 414.6 195 464.4V729Z' },
  { x: 2625, advance: 665, left: 24, right: 642, d: 'M336.5 738Q239.5 738 169.5 704Q99.5 670 61.8 608.8Q24 547.5 24 465.5Q24 379 62.5 317Q101 255 171.5 221.5Q242 188 337 188Q440.5 188 511 225.8Q581.5 263.5 615 332Q648.5 400.5 640 494H172.5Q174 540 195.2 571.8Q216.5 603.5 254.7 620.3Q293 637 343.5 637Q399.5 637 441.8 616Q484 595 495 561H635Q625 616 584 655.8Q543 695.5 479.2 716.7Q415.5 738 336.5 738ZM169 422 163.5 412H504.5L497 421.5Q497 377.5 477.8 347Q458.5 316.5 422.8 300.7Q387 285 337 285Q287 285 250.2 301.7Q213.5 318.5 193 349.2Q172.5 380 169 422Z' },
  { x: 3290, advance: 397, left: 53, right: 388, d: 'M52.9 729V196.6H181.4L187.1 285.7H192.6Q209.6 241.1 248.7 215.1Q287.9 189 341.9 189Q356 189 367.7 189.9Q379.4 190.7 388.1 192.6V321.1Q377.4 318.3 364.5 317.1Q351.6 315.9 338.9 315.9Q296.4 315.9 264.7 331Q233 346.1 214.9 377.6Q196.7 409 194.6 458.1V729Z' },
];
const GLYPHS = TRAINER_GLYPHS;

/** Each glyph's offset with `tracking` (em) between them, and the ink's left and right edges. */
export function trainerLayout(tracking: number): { at: (i: number) => number; left: number; right: number } {
  const space = tracking * EM;
  const at = (i: number) => GLYPHS[i].x + i * space;
  return { at, left: at(0) + GLYPHS[0].left, right: at(GLYPHS.length - 1) + GLYPHS[GLYPHS.length - 1].right };
}

/**
 * Trainer as an image, its ink from the T's left to the r's right, the
 * capitals' top to the baseline (the a and e dip just under it, drawn
 * outside the box). `tracking` (in em) spaces the letters out; the width
 * follows the height given (className).
 */
export function TrainerMark({ tracking, className }: { tracking: number; className: string }) {
  const { at, left, right } = trainerLayout(tracking);
  return (
    <svg viewBox={`${left} 0 ${right - left} ${CAP}`} aria-hidden="true" fill="currentColor"
      style={{ aspectRatio: `${right - left} / ${CAP}` }} className={`overflow-visible ${className}`}>
      {GLYPHS.map((glyph, i) => <path key={i} transform={`translate(${at(i)} 0)`} d={glyph.d} />)}
    </svg>
  );
}

/** CFOP with the cube's green O. */
export function CfopWord(): ReactNode {
  return <>CF<span style={{ color: STICKER_COLOURS.green }}>O</span>P</>;
}

/** The capitals' top to the baseline as the line box, so two lines meet the icon's top and bottom edges. */
const TRIM = '[text-box:trim-both_cap_alphabetic]';

/**
 * The app's name: CFOP over Trainer, as tall as the icon beside it (`--h`),
 * large on the top page and small in every page's header: CFOP's capitals
 * start at the icon's top, Trainer's baseline is its bottom, centred under
 * CFOP. Trainer keeps its letters' own spacing rather than spreading them to
 * CFOP's width, which would leave lower case far apart; its capital is a
 * little over a quarter of the height, so the lower case still reads in the
 * header.
 */
export function BrandStack({ label }: { label: string }) {
  return (
    <span className="flex h-[var(--h)] flex-col justify-between">
      <span className="sr-only">{label}</span>
      <span aria-hidden className={`${TRIM} block text-[calc(var(--h)*0.82)] leading-none font-extrabold tracking-[-0.02em]`}><CfopWord /></span>
      <TrainerMark tracking={0.03} className="block h-[calc(var(--h)*0.29)] w-auto self-center text-zinc-500 dark:text-zinc-400" />
    </span>
  );
}
