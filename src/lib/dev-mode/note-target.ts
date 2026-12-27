// What a developer note points at, read from the page: a part of the screen
// (the element picked, widened to the control or drawing it belongs to) or
// an area dragged out. Parts are named by their `data-ui` mark, which is the
// component's name in the source (`data-ui="SettingRow"`), so a mark can be
// searched for; the marks around a part say where it is.

export interface Rect { x: number; y: number; width: number; height: number }

export interface NotePart {
  /** Its own mark, if it has one. */
  ui: string | null;
  tag: string;
  id: string | null;
  role: string | null;
  /** aria-label, title or alt. */
  label: string | null;
  /** The start of its text, spaces collapsed. */
  text: string;
  /** The start of its classes. */
  className: string;
  /** From the nearest marked part down to it, e.g. `[data-ui="SettingRow"] > div:nth-of-type(1) > span`. */
  selector: string;
  rect: Rect;
}

/** A note on a help text, written from the list of help texts (/help-texts). */
export interface HelpNoteTarget {
  /** The message to change, in `file` (both locales). */
  key: string;
  file: string;
  /** Where the (i) is, as i18n/help.ts lists it. */
  screen: string;
  ui: string;
  /** The text when the note was written. */
  en: string;
  ja: string;
}

/** A part of the component catalog (/components) a note is on: what it is called there and where it is written. */
export interface CatalogNote {
  /** Both sides' names, the variant's too on a specimen: `ボタン「主ボタン」（buttonClass / primary）`. */
  name: string;
  file: string;
}

export interface NoteTarget {
  kind: 'element' | 'area' | 'help';
  /** Where it is in the window, in CSS pixels. */
  rect: Rect;
  /** How far the page was scrolled. */
  scroll: { x: number; y: number };
  /** The part picked, or the smallest part holding the whole area. */
  part: NotePart;
  /** The marks around it, nearest first, with the element's id when it has one (`Panel#settings`). */
  path: string[];
  /** An area's marked parts inside it, in page order (with the element's id, as in `path`). */
  inside?: { ui: string; text: string }[];
  /** How the screenshot went, for looking into one that is missing or wrong. */
  shot?: ShotInfo;
  /** A help text's note: which text to change. */
  help?: HelpNoteTarget;
  /** On the component catalog: the specimen (or the part's entry) picked, or an area's, in page order. */
  catalog?: CatalogNote[];
  /**
   * The screen's state when the part was picked (diagnostics.ts NoteContext):
   * what the screen registered (a practice's case and settings, the smart
   * cube), the cubes on the page and the latest events kept in developer mode.
   */
  context?: unknown;
}

export interface ShotInfo {
  /** `ok`, `blank` (drawn as one colour every time, so left out), `failed` or `timeout`. */
  result: 'ok' | 'blank' | 'failed' | 'timeout';
  /** The element copied (its mark or tag) and its size in CSS pixels. */
  holder?: string;
  holderSize?: [number, number];
  /** The part of the window drawn, after fitting it to the element copied. */
  drawn?: Rect;
  scale?: number;
  /** Draws of the copy until it showed more than one colour. */
  attempts?: number;
  /** Characters in the copy (the SVG it is drawn from). */
  svgChars?: number;
  ms?: number;
  error?: string;
}

/** Marks what developer mode draws, so it is never picked or drawn into a screenshot. */
export const DEV_LAYER_ATTRIBUTE = 'data-dev-layer';
/** The catalog's marks on an entry or a specimen (components/catalog/frame.tsx): what it is called, its file, and the specimen pressed last. */
export const CATALOG_NAME = 'data-catalog-name';
export const CATALOG_FILE = 'data-catalog-file';
export const CATALOG_OPENED = 'data-catalog-opened';
const TEXT_MAX = 160;
const PATH_MAX = 8;
const INSIDE_MAX = 16;

const isLayer = (element: Element) => !!element.closest(`[${DEV_LAYER_ATTRIBUTE}]`);
const collapse = (text: string, max = TEXT_MAX) => {
  const value = text.replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};
/** Its text as shown (blocks apart), else its text content (a drawing's). */
const textOf = (element: Element) => (element instanceof HTMLElement ? element.innerText : element.textContent) ?? '';
const markOf = (element: Element) => {
  const ui = element.getAttribute('data-ui');
  return ui && element.id ? `${ui}#${element.id}` : ui;
};
const rectOf = (element: Element): Rect => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
};

/** Controls and drawings are picked whole, not the text or shape inside them. */
const WHOLE = 'button, a, label, input, select, textarea, summary, [role="button"], [role="radio"], [role="switch"], [role="tab"], [role="checkbox"], [role="menuitem"]';

/** The part under a point, or null over developer mode's own layer. */
export function partAt(x: number, y: number): Element | null {
  const element = document.elementsFromPoint(x, y).find((candidate) => !isLayer(candidate));
  if (!element || element === document.documentElement) return null;
  return widen(element);
}

function widen(element: Element): Element {
  let part = element;
  // A drawing's shape stands for the whole drawing.
  for (let svg = part.closest('svg'); svg; svg = svg.parentElement?.closest('svg') ?? null) part = svg;
  return part.closest(WHOLE) ?? part;
}

function selectorOf(element: Element): string {
  const steps: string[] = [];
  let node: Element | null = element;
  while (node && node !== document.body && steps.length < 6) {
    const ui = node.getAttribute('data-ui');
    if (ui) { steps.unshift(`[data-ui="${ui}"]`); break; }
    const tag = node.tagName.toLowerCase();
    const parent: Element | null = node.parentElement;
    const same = parent ? Array.from(parent.children).filter((child) => child.tagName === node!.tagName) : [];
    steps.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
    node = parent;
  }
  return steps.join(' > ');
}

function describe(element: Element): NotePart {
  const label = element.getAttribute('aria-label') ?? element.getAttribute('title') ?? element.getAttribute('alt');
  const className = typeof element.className === 'string' ? element.className : element.getAttribute('class') ?? '';
  return {
    ui: element.getAttribute('data-ui'),
    tag: element.tagName.toLowerCase(),
    id: element.id || null,
    role: element.getAttribute('role'),
    label: label ? collapse(label) : null,
    text: collapse(textOf(element)),
    className: collapse(className, 300),
    selector: selectorOf(element),
    rect: rectOf(element),
  };
}

function pathOf(element: Element): string[] {
  const path: string[] = [];
  for (let node: Element | null = element.parentElement; node && path.length < PATH_MAX; node = node.parentElement) {
    const mark = markOf(node);
    if (mark) path.push(mark);
  }
  return path;
}

const catalogNote = (element: Element): CatalogNote => ({ name: element.getAttribute(CATALOG_NAME)!, file: element.getAttribute(CATALOG_FILE) ?? '' });

/**
 * The catalog's entry or specimen an element is in. A dialog a specimen
 * opened is outside it: the specimen pressed last.
 */
export function catalogOf(element: Element): CatalogNote | null {
  const own = element.closest(`[${CATALOG_NAME}]`)
    ?? (element.closest('dialog') ? document.querySelector(`[${CATALOG_OPENED}]`) : null);
  return own && catalogNote(own);
}

/** The specimens an area touches, or the entry it is in. */
function catalogIn(holder: Element, overlaps: (element: Element) => boolean): CatalogNote[] {
  const inside = [...holder.querySelectorAll(`[data-catalog-variant]`)].filter(overlaps).slice(0, INSIDE_MAX).map(catalogNote);
  const around = catalogOf(holder);
  return inside.length > 0 ? inside : around ? [around] : [];
}

/** What a note's part is called: the catalog's names for one there, else its mark, else its tag and the nearest mark around it. */
export function partName(target: Pick<NoteTarget, 'part' | 'path' | 'help' | 'catalog'>): string {
  const { part, path, help, catalog } = target;
  if (help) return help.key;
  if (catalog?.length) return catalog.map(({ name }) => name).join('、');
  if (part?.ui) return part.ui;
  const tag = part?.tag ?? '';
  return path?.[0] ? `${tag} · ${path[0]}` : tag;
}

const scroll = () => ({ x: Math.round(window.scrollX), y: Math.round(window.scrollY) });

export function elementTarget(element: Element): NoteTarget {
  const part = describe(element);
  const catalog = catalogOf(element);
  return { kind: 'element', rect: part.rect, scroll: scroll(), part, path: pathOf(element), ...(catalog && { catalog: [catalog] }) };
}

const contains = (outer: DOMRect, inner: Rect) => outer.left <= inner.x + 1 && outer.top <= inner.y + 1
  && outer.right >= inner.x + inner.width - 1 && outer.bottom >= inner.y + inner.height - 1;

const pinned = (element: Element) => ['fixed', 'sticky'].includes(getComputedStyle(element).position);

/**
 * The smallest element (not the page's own) holding the whole of `rect`.
 * With `maxHeight` it stops below an element taller than that, and at a
 * fixed or sticky one (the header, a dialog), whose place in a copy of the
 * page is not where it is shown: the element it stops at may then hold only
 * part of `rect`.
 */
export function holderOf(rect: Rect, maxHeight = Infinity): Element {
  let node = document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).find((candidate) => !isLayer(candidate)) ?? null;
  // The last element on the way with a box of its own (not `display: contents`).
  let boxed: Element | null = null;
  while (node && node !== document.body) {
    const box = node.getBoundingClientRect();
    if (box.width > 0 || box.height > 0) {
      if (contains(box, rect)) return node;
      boxed = node;
    }
    const parent: Element | null = node.parentElement;
    if (maxHeight !== Infinity && (pinned(node) || !parent || parent.getBoundingClientRect().height > maxHeight)) break;
    node = parent;
  }
  // Stopped on the way: the last element with a box; else the page.
  return node && node !== document.body ? boxed ?? node : document.body;
}

export function areaTarget(rect: Rect): NoteTarget {
  const holder = holderOf(rect);
  const overlaps = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.right > rect.x && box.left < rect.x + rect.width
      && box.bottom > rect.y && box.top < rect.y + rect.height;
  };
  const inside: { ui: string; text: string }[] = [];
  for (const element of holder.querySelectorAll('[data-ui]')) {
    if (inside.length >= INSIDE_MAX) break;
    if (overlaps(element) && !isLayer(element)) inside.push({ ui: markOf(element)!, text: collapse(textOf(element), 80) });
  }
  const rounded = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  const catalog = catalogIn(holder, overlaps);
  return { kind: 'area', rect: rounded, scroll: scroll(), part: describe(holder), path: pathOf(holder), inside, ...(catalog.length > 0 && { catalog }) };
}
