import type { SelectionPreset } from '@/lib/selection-presets-store';
import type { Practice } from '@/types/practice';

// Sets of cases (docs/case-sets.md): two every list has, Learning and
// Learned, a list's fixed one for the 2-look method, and the user's own.
// Pure: what a set is and how it looks. The records are kept by
// selection-presets-store.ts, the set a list shows by case-view-store.ts.

/** The two built-in sets a case can be put in. Their records are written with the first case, under these ids. */
export const LEARNING = 'learning';
export const LEARNED = 'learned';
/** The name an older version, which knows no built-in sets, shows for each. */
export const STATUS_NAMES: Record<string, string> = { [LEARNING]: 'Learning', [LEARNED]: 'Learned' };
export const isStatusSet = (id: string) => id === LEARNING || id === LEARNED;

/**
 * The cases of 2-look OLL's second step (the corners, edges oriented: OCLL)
 * and 2-look PLL's two steps (T and Y for the corners, then the edges).
 * Never stored, changed or marked on a case: only chosen in a list.
 */
export const TWO_LOOK: Partial<Record<Practice, { id: string; name: string; ids: string[] }>> = {
  oll: { id: '2look-oll', name: '2-Look OLL', ids: ['OLL-21', 'OLL-22', 'OLL-23', 'OLL-24', 'OLL-25', 'OLL-26', 'OLL-27'] },
  pll: { id: '2look-pll', name: '2-Look PLL', ids: ['Ua', 'Ub', 'H', 'Z', 'T', 'Y'] },
};

// No sticker's colour, nor the star's or a result tag's.
export const SET_COLORS = ['violet', 'pink', 'cyan', 'brown', 'gray'] as const;
export type SetColor = (typeof SET_COLORS)[number];
export const SET_ICONS = ['bookmark', 'flag', 'heart', 'bolt', 'eye', 'target', 'flame', 'gem'] as const;
export type SetIcon = (typeof SET_ICONS)[number];
/** Those and the built-in sets' own. */
export type SetGlyph = SetIcon | 'book' | 'cap' | 'steps';

export interface CaseSet {
  id: string;
  /** `status`: Learning or Learned. `fixed`: the 2-look one. `own`: the user's. */
  kind: 'status' | 'fixed' | 'own';
  /** An own set's name, or a fixed one's; Learning's and Learned's are translated where they are shown (setName). */
  name: string;
  ids: readonly string[];
  /** Null: the text's colour (a fixed set). */
  color: SetColor | null;
  icon: SetGlyph;
}

const isColor = (value: unknown): value is SetColor => SET_COLORS.includes(value as SetColor);
const isIcon = (value: unknown): value is SetIcon => SET_ICONS.includes(value as SetIcon);

/**
 * The look of a set without one: saved before sets had looks, or by an older
 * version, which drops them. Worked out from its id, so it is the same on
 * every device and two old sets seldom look alike.
 */
function defaultLook(id: string): { color: SetColor; icon: SetIcon } {
  let hash = 0x811c9dc5;
  for (const char of id) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  return { color: SET_COLORS[hash % SET_COLORS.length], icon: SET_ICONS[(hash >>> 8) % SET_ICONS.length] };
}

/** A list's sets in the order they are shown: Learning, Learned, the 2-look one, then the user's own as they were made. */
export function caseSets(practice: Practice, records: readonly SelectionPreset<string>[]): CaseSet[] {
  const idsOf = (id: string) => records.find((record) => record.id === id)?.ids ?? [];
  const fixed = TWO_LOOK[practice];
  return [
    { id: LEARNING, kind: 'status', name: STATUS_NAMES[LEARNING], ids: idsOf(LEARNING), color: 'violet', icon: 'book' },
    { id: LEARNED, kind: 'status', name: STATUS_NAMES[LEARNED], ids: idsOf(LEARNED), color: 'cyan', icon: 'cap' },
    ...(fixed ? [{ ...fixed, kind: 'fixed' as const, color: null, icon: 'steps' as const }] : []),
    ...records.filter((record) => !isStatusSet(record.id)).map((record): CaseSet => {
      const look = defaultLook(record.id);
      return {
        id: record.id, kind: 'own', name: record.name, ids: record.ids,
        color: isColor(record.color) ? record.color : look.color,
        icon: isIcon(record.icon) ? record.icon : look.icon,
      };
    }),
  ];
}

/** The look a new set starts with: the first icon no set has yet, and the colour used least. */
export function nextLook(sets: readonly CaseSet[]): { color: SetColor; icon: SetIcon } {
  const uses = (color: SetColor) => sets.filter((set) => set.color === color).length;
  return {
    color: [...SET_COLORS].sort((a, b) => uses(a) - uses(b))[0],
    icon: SET_ICONS.find((icon) => !sets.some((set) => set.icon === icon)) ?? SET_ICONS[0],
  };
}
