import type { SelectionPreset } from '@/lib/selection-presets-store';
import type { Practice } from '@/types/practice';

// Labels on cases (docs/case-labels.md): two every list has, Learning and
// Learned, a list's fixed one for the 2-look method, and the user's own.
// Pure: what a label is and how it looks. The records are kept by
// selection-presets-store.ts, the label a list shows by case-view-store.ts.

/** The two built-in labels a case can be given, or both. Their records are written with the first case, under these ids. */
export const LEARNING = 'learning';
export const LEARNED = 'learned';
/** The name an older version, which knows no built-in labels, shows for each. */
export const BUILT_IN_NAMES: Record<string, string> = { [LEARNING]: 'Learning', [LEARNED]: 'Learned' };
export const isBuiltIn = (id: string) => id === LEARNING || id === LEARNED;

/**
 * The cases of 2-look OLL's second step (the corners, edges oriented: OCLL)
 * and 2-look PLL's two steps (T and Y for the corners, then the edges).
 * Never stored, changed or marked on a case: only chosen in a list.
 */
export const TWO_LOOK: Partial<Record<Practice, { id: string; name: string; ids: string[] }>> = {
  oll: { id: '2look-oll', name: '2-Look OLL', ids: ['OLL-21', 'OLL-22', 'OLL-23', 'OLL-24', 'OLL-25', 'OLL-26', 'OLL-27'] },
  pll: { id: '2look-pll', name: '2-Look PLL', ids: ['Ua', 'Ub', 'H', 'Z', 'T', 'Y'] },
};

// No sticker's colour, nor the star's or a result tag's. A new one goes last: defaultLook reads both lists from the start.
export const LABEL_COLORS = ['violet', 'pink', 'cyan', 'brown', 'gray', 'olive'] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];
export const LABEL_ICONS = ['bookmark', 'flag', 'heart', 'bolt', 'eye', 'target', 'flame', 'gem', 'alert', 'bulb', 'crown', 'moon'] as const;
export type LabelIcon = (typeof LABEL_ICONS)[number];
/** Those and the built-in labels' own. */
export type LabelGlyph = LabelIcon | 'book' | 'cap' | 'steps';

export interface CaseLabel {
  id: string;
  /** `status`: Learning or Learned. `fixed`: the 2-look one. `own`: the user's. */
  kind: 'status' | 'fixed' | 'own';
  /** An own label's name, or a fixed one's; Learning's and Learned's are translated where they are shown (labelName). */
  name: string;
  ids: readonly string[];
  /** Null: the text's colour (a fixed label). */
  color: LabelColor | null;
  icon: LabelGlyph;
}

const isColor = (value: unknown): value is LabelColor => LABEL_COLORS.includes(value as LabelColor);
const isIcon = (value: unknown): value is LabelIcon => LABEL_ICONS.includes(value as LabelIcon);

/** How many colours and icons there were at first (defaultLook). */
const FIRST_COLORS = 5;
const FIRST_ICONS = 8;

/**
 * The look of a label without one: saved before they had looks, or by an
 * older version, which drops them. Worked out from its id, so it is the same
 * on every device and two old labels seldom look alike. Only among the
 * colours and icons there were at first, however many there are now: with
 * more, every such label would change its look.
 */
function defaultLook(id: string): { color: LabelColor; icon: LabelIcon } {
  let hash = 0x811c9dc5;
  for (const char of id) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  return { color: LABEL_COLORS[hash % FIRST_COLORS], icon: LABEL_ICONS[(hash >>> 8) % FIRST_ICONS] };
}

/** A list's labels in the order they are shown: Learning, Learned, the 2-look one, then the user's own as they were made. */
export function caseLabels(practice: Practice, records: readonly SelectionPreset<string>[]): CaseLabel[] {
  const idsOf = (id: string) => records.find((record) => record.id === id)?.ids ?? [];
  const fixed = TWO_LOOK[practice];
  return [
    { id: LEARNING, kind: 'status', name: BUILT_IN_NAMES[LEARNING], ids: idsOf(LEARNING), color: 'violet', icon: 'book' },
    { id: LEARNED, kind: 'status', name: BUILT_IN_NAMES[LEARNED], ids: idsOf(LEARNED), color: 'cyan', icon: 'cap' },
    ...(fixed ? [{ ...fixed, kind: 'fixed' as const, color: null, icon: 'steps' as const }] : []),
    ...records.filter((record) => !isBuiltIn(record.id)).map((record): CaseLabel => {
      const look = defaultLook(record.id);
      return {
        id: record.id, kind: 'own', name: record.name, ids: record.ids,
        color: isColor(record.color) ? record.color : look.color,
        icon: isIcon(record.icon) ? record.icon : look.icon,
      };
    }),
  ];
}

/** The labels a case has. A fixed one is never on a case. */
export const labelsOf = (labels: readonly CaseLabel[], caseId: string) => labels.filter((label) => label.kind !== 'fixed' && label.ids.includes(caseId));

/**
 * The look a new label starts with, drawn at random: a colour and an icon
 * none of the list's other own labels has, while there are any left, and then
 * at least not both of another's. Learning's and Learned's icons are never an
 * own label's, so it never looks like one of them.
 */
export function randomLook(labels: readonly CaseLabel[], random: () => number = Math.random): { color: LabelColor; icon: LabelIcon } {
  const own = labels.filter((label) => label.kind === 'own');
  const free = <T,>(all: readonly T[], of: (label: CaseLabel) => unknown) => {
    const left = all.filter((one) => !own.some((label) => of(label) === one));
    return left.length > 0 ? left : all;
  };
  const icons = free(LABEL_ICONS, (label) => label.icon);
  const looks = free(LABEL_COLORS, (label) => label.color).flatMap((color) => icons.map((icon) => ({ color, icon })));
  const fresh = looks.filter(({ color, icon }) => !own.some((label) => label.color === color && label.icon === icon));
  const from = fresh.length > 0 ? fresh : looks;
  return from[Math.floor(random() * from.length)];
}

/** Which label, as analytics may know it: an own one never by its name. */
export type LabelSort = 'learning' | 'learned' | '2look' | 'own';
export const labelSort = (label: CaseLabel): LabelSort =>
  label.kind === 'own' ? 'own' : label.kind === 'fixed' ? '2look' : label.id === LEARNING ? 'learning' : 'learned';
