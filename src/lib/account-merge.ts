// Merging two versions of an account's data that grew apart: what this device
// (or this tab) changed since they were last the same, and what another one
// did. Three-way: `base` is where both began, so what one side lacks was
// deleted there, never "missing here". Pure, see scripts/verify-account-merge.mts;
// the rules a person can check are the table in docs/accounts.md.
//
// - Times, algorithms and labels are merged record by record. What
//   either side added stays, once; what either side deleted stays deleted,
//   unless the other side has put work into it since (a time recorded, its
//   moves or cases changed): then it stays, with the new work only. Each case
//   is given a label, or loses it, on its own.
// - A setting (each field, the language, each list's chosen cases) is taken
//   from the side that changed it; changed on both, the later change.

import type { AccountData } from '@/lib/account-data';
import { algorithmKey, PRESET_ID_PREFIX, PRESETS_LISTED } from '@/lib/algorithm-presets';
import { isBuiltIn } from '@/lib/case-labels';
import type { Auf } from '@/types/pll';

export const SETTINGS_KEY = 'pll-app:practice-settings:v1';
/** Each algorithm list, and the field naming a record's case. */
const ALGORITHM_KEYS: Record<string, string> = {
  'pll-app:algorithms:v1': 'pllId', 'pll-app:f2l-algorithms:v1': 'f2lId', 'pll-app:oll-algorithms:v1': 'ollId',
};
const TIME_KEYS = new Set(['pll-app:random-solves:v1', 'pll-app:f2l-random-solves:v1', 'pll-app:oll-random-solves:v1']);
const SELECTION_KEYS = new Set(['pll-app:pll-selection-presets:v1', 'pll-app:f2l-selection-presets:v1', 'pll-app:oll-selection-presets:v1']);
/** Settings from before the shared one: read when it is missing, never written. */
const LEGACY_SETTINGS = ['pll-app:f2l-auf-display:v1', 'pll-app:f2l-trainer-mode:v1', 'pll-app:f2l-scramble-settings:v1',
  'pll-app:oll-trainer-settings:v1', 'pll-app:pll-trainer-settings:v1'];
const isWhole = (key: string) => key !== SETTINGS_KEY && !(key in ALGORITHM_KEYS) && !TIME_KEYS.has(key) && !SELECTION_KEYS.has(key);

type Obj = Record<string, unknown>;
type Item = Obj & { id: string };
type Stamps = Record<string, string>;

export interface Merge {
  /** What both sides began from. */
  base: AccountData;
  mine: AccountData;
  theirs: AccountData;
  /**
   * What this side sent last without hearing back: theirs may have grown from
   * it. A record in it that `mine` lacks was deleted here after it was sent.
   */
  sent?: AccountData | null;
  /**
   * An earlier version of this side's that another tab had too and may have
   * sent. A record in it that `mine` lacks was deleted here since.
   */
  before?: AccountData | null;
  /** When theirs was saved, for a setting an older version changed without noting when. */
  theirsAt?: string | null;
}

const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** The same content, whatever the order of an object's fields. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  return keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length && keys.every((key) => same(a[key], b[key]));
}
function parse(value: string | undefined): unknown {
  if (value === undefined) return undefined;
  try { return JSON.parse(value) as unknown; } catch { return undefined; }
}
const items = (value: string | undefined): Item[] => {
  const list = parse(value);
  return Array.isArray(list) ? list.filter((item): item is Item => isObject(item) && typeof item.id === 'string') : [];
};
const settingsOf = (data: AccountData): Obj => {
  const value = parse(data[SETTINGS_KEY]);
  return isObject(value) ? value : {};
};
/** When each setting was last changed, kept in the settings themselves (`at`; older versions leave it out). */
const stampsOf = (data: AccountData): Stamps => {
  const at = settingsOf(data).at;
  return isObject(at) ? Object.fromEntries(Object.entries(at).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
};
const byId = <T extends Item>(list: readonly T[]) => new Map(list.map((item) => [item.id, item]));
/** An id for a copy, the same however often the same two versions are merged. */
function copyId(id: string, content: unknown): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(content)) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  return `${id}.${hash.toString(36)}`;
}

/** Which side a value is from: the one that changed it, or `both` when both did, differently. */
function changedBy({ base, mine, theirs, sent }: { base: unknown; mine: unknown; theirs: unknown; sent?: { value: unknown } | null }): 'mine' | 'theirs' | 'both' {
  if (same(mine, theirs)) return 'theirs';
  if (sent && same(theirs, sent.value)) return 'mine';
  if (same(theirs, base)) return 'mine';
  if (same(mine, base) && (!sent || same(sent.value, base))) return 'theirs';
  return 'both';
}

// --- Settings

/**
 * The settings as the parts that are changed on their own: a field, or two
 * that only make sense together (the AUF choice, a scramble's two colours).
 */
function unitsOf(settings: Obj): Map<string, unknown> {
  const units = new Map<string, unknown>();
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'at') continue;
    if (key === 'randomAuf' || key === 'alignAuf') units.set('auf', [settings.randomAuf, settings.alignAuf]);
    else if ((key === 'aufDisplays' || key === 'tops') && isObject(value)) {
      for (const [practice, own] of Object.entries(value)) units.set(`${key}.${practice}`, own);
    } else if (key === 'solves' && isObject(value)) {
      for (const [event, own] of Object.entries(value)) {
        if (!isObject(own)) continue;
        for (const [field, setting] of Object.entries(own)) {
          if (field === 'top' || field === 'front') units.set(`solves.${event}.colours`, [own.top, own.front]);
          else units.set(`solves.${event}.${field}`, setting);
        }
      }
    } else units.set(key, value);
  }
  return units;
}
function fromUnits(units: Map<string, unknown>): Obj {
  const settings: Obj = {};
  for (const [unit, value] of units) {
    if (value === undefined) continue;
    const path = unit.split('.');
    let target = settings;
    for (const part of path.slice(0, -1)) target = (target[part] ??= {}) as Obj;
    const field = path[path.length - 1];
    if (unit === 'auf' || (path[0] === 'solves' && field === 'colours')) {
      const [first, second] = value as [unknown, unknown];
      const names = unit === 'auf' ? ['randomAuf', 'alignAuf'] : ['top', 'front'];
      if (first !== undefined) target[names[0]] = first;
      if (second !== undefined) target[names[1]] = second;
    } else target[field] = value;
  }
  return settings;
}
/** A first save writes the defaults too: one nobody chose is no change (DEFAULT_PRACTICE_SETTINGS). */
function chosen(unit: string, value: unknown): unknown {
  if (unit === 'aufDisplay') return value ?? 'cube';
  if (unit === 'trainerMode') return value ?? 'inverse';
  if (unit === 'auf') return value === undefined ? [false, true] : [(value as unknown[])[0] ?? false, (value as unknown[])[1] ?? false];
  return value;
}

/**
 * Whose choice of a setting stays: the side's that changed it since `base`,
 * or on both the later one, theirs when neither says. Choosing again what it
 * was is a choice too, which only its note tells.
 */
function chooseSide(unit: string, values: { base: unknown; mine: unknown; theirs: unknown; sent?: { value: unknown } | null },
  at: Record<'base' | 'mine' | 'theirs' | 'sent', Stamps>, theirsAt: string | null): 'mine' | 'theirs' {
  const { base, mine, theirs, sent } = values;
  const as = (value: unknown, stamp: string | undefined, other: unknown, otherStamp: string | undefined) => same(value, other) && stamp === otherStamp;
  if (!same(mine, theirs)) {
    // An older version drops the notes with any setting it saves: the same value without one is no change.
    const theirsIs = (value: unknown, stamp: string | undefined) => same(theirs, value) && (at.theirs[unit] === stamp || at.theirs[unit] === undefined);
    if (sent && theirsIs(sent.value, at.sent[unit])) return 'mine';
    if (theirsIs(base, at.base[unit])) return 'mine';
    if (as(mine, at.mine[unit], base, at.base[unit]) && (!sent || as(sent.value, at.sent[unit], base, at.base[unit]))) return 'theirs';
  }
  const noted = at.theirs[unit];
  // The same note under another value means an older version made the change, saying nothing.
  const stale = !same(theirs, base) && (noted === at.base[unit] || noted === at.sent[unit]);
  const their = noted && !stale ? noted : same(mine, theirs) ? '' : theirsAt ?? '';
  return (at.mine[unit] ?? '') > their ? 'mine' : 'theirs';
}

/**
 * `data` with `key` set to `value`, and when each setting it changes was
 * changed, which only the device making the change knows. Records say so
 * themselves (recordedAt, updatedAt).
 */
export function writeKey(data: AccountData, key: string, value: string, now: string): AccountData {
  const next = { ...data, [key]: value };
  if (key !== SETTINGS_KEY && !isWhole(key)) return next;
  const settings = settingsOf(next);
  const changed: string[] = [];
  if (key === SETTINGS_KEY) {
    const before = unitsOf(settingsOf(data));
    const after = unitsOf(settings);
    for (const unit of new Set([...before.keys(), ...after.keys()])) {
      if (!same(chosen(unit, before.get(unit)), chosen(unit, after.get(unit)))) changed.push(unit);
    }
  } else {
    if (data[key] === value) return next;
    // Beside settings kept the old way only, a new entry would hide them.
    if (next[SETTINGS_KEY] === undefined && LEGACY_SETTINGS.some((old) => next[old] !== undefined)) return next;
    changed.push(key);
  }
  const at = { ...stampsOf(data), ...Object.fromEntries(changed.map((unit) => [unit, now])) };
  if (Object.keys(at).length > 0) next[SETTINGS_KEY] = JSON.stringify({ ...settings, at });
  return next;
}

// --- Records

/** Their list, with what only this side has put in by when it was recorded (both are newest first). */
function mergeTimes(base: Item[], mine: Item[], theirs: Item[], sent: Item[]): Item[] {
  const [inBase, inMine, inTheirs, inSent] = [byId(base), byId(mine), byId(theirs), byId(sent)];
  const kept = theirs.filter(({ id }) => inMine.has(id) || !(inBase.has(id) || inSent.has(id)));
  const added = mine.filter(({ id }) => !inTheirs.has(id) && !inBase.has(id));
  const out: Item[] = [];
  let next = 0;
  for (const time of kept) {
    while (next < added.length && text(added[next].recordedAt) > text(time.recordedAt)) out.push(added[next++]);
    out.push(time);
  }
  return [...out, ...added.slice(next)];
}

const timesOf = (record: Item | undefined): Item[] => (Array.isArray(record?.times) ? (record.times as Item[]).filter((t) => isObject(t) && typeof t.id === 'string') : []);
const movesOf = (record: Item) => algorithmKey((record.auf ?? 'U0') as Auf, text(record.algorithm));
/** As it was made: nothing chosen, edited or timed on it. */
const untouched = (record: Item) => record.updatedAt === record.createdAt && timesOf(record).length === 0;
const newer = (a: unknown, b: unknown) => (text(a) > text(b) ? a : b);

function mergeAlgorithms(caseField: string, lists: { base: Item[]; mine: Item[]; theirs: Item[]; sent: Item[] }, listedAgain: boolean): Item[] {
  const { base, mine, theirs, sent } = lists;
  const [inBase, inMine, inTheirs, inSent] = [byId(base), byId(mine), byId(theirs), byId(sent)];
  const known = (id: string) => inBase.has(id) || inSent.has(id);
  const keyOf = (record: Item) => `${text(record[caseField])} ${movesOf(record)}`;

  /** Deleted on the other side: what this one has done with it since, if anything. */
  const since = (record: Item, before: (Item | undefined)[]): Item | null => {
    const old = new Set(before.flatMap(timesOf).map((time) => time.id));
    const times = timesOf(record).filter((time) => !old.has(time.id));
    const edited = before.every((b) => !b || movesOf(b) !== movesOf(record));
    return times.length > 0 || edited ? { ...record, times, isStarred: false } : null;
  };

  /** Theirs as it stays, its times made before a deletion here left out; null when it goes. */
  const theirKept = new Map(theirs.map((t) => [t.id, inMine.has(t.id) || !known(t.id) ? t : since(t, [inBase.get(t.id), inSent.get(t.id)])]));

  // The same algorithm under two ids: both sides listed the presets, or
  // added it, or one deleted it and added it again.
  const sameAs = new Map<string, string>();
  const unmatched = mine.filter(({ id }) => !inTheirs.has(id));
  if (unmatched.length > 0) {
    const free = new Map<string, string>();
    for (const record of theirs) if (!inMine.has(record.id) && theirKept.get(record.id) && !free.has(keyOf(record))) free.set(keyOf(record), record.id);
    for (const record of unmatched) {
      const id = free.get(keyOf(record));
      if (id === undefined) continue;
      sameAs.set(record.id, id);
      free.delete(keyOf(record));
    }
  }
  const listed = theirs.some((record) => ((record.v as number | undefined) ?? 1) >= PRESETS_LISTED);

  const out = new Map<string, Item>();
  /** Adds a record, or its times to the case's record with the same moves. */
  const place = (record: Item, onto?: string) => {
    const id = onto ?? record.id;
    const there = out.get(id);
    if (!there) { out.set(id, { ...record, id }); return; }
    out.set(id, {
      ...there,
      times: mergeTimes([], timesOf(record), timesOf(there), []),
      createdAt: text(record.createdAt) < text(there.createdAt) ? record.createdAt : there.createdAt,
      updatedAt: newer(record.updatedAt, there.updatedAt),
    });
  };
  const later: (() => void)[] = [];
  for (const t of theirs) {
    const m = inMine.get(t.id);
    const [b, s] = [inBase.get(t.id), inSent.get(t.id)];
    if (!m) {
      const kept = theirKept.get(t.id);
      if (kept) place(kept);
      continue;
    }
    const record: Item = { ...t };
    for (const field of new Set([...Object.keys(t), ...Object.keys(m)])) {
      if (['id', 'times', 'isStarred', 'auf', 'algorithm'].includes(field)) continue;
      if (field === 'updatedAt') record.updatedAt = newer(m.updatedAt, t.updatedAt);
      else if (changedBy({ base: b?.[field], mine: m[field], theirs: t[field], sent: s && { value: s[field] } }) === 'mine') record[field] = m[field];
    }
    const moves = movesOf(m) === movesOf(t) ? 'theirs'
      : changedBy({ base: b && movesOf(b), mine: movesOf(m), theirs: movesOf(t), sent: s && { value: movesOf(s) } });
    const side = moves !== 'both' ? moves : untouched(m) ? 'theirs' : untouched(t) ? 'mine' : 'both';
    if (side === 'both') {
      // Edited to different moves: both stay, this side's beside theirs, with the times made here.
      const before = new Set([b, s, t].flatMap(timesOf).map((time) => time.id));
      record.times = mergeTimes(timesOf(b), timesOf(m).filter((time) => before.has(time.id)), timesOf(t), timesOf(s));
      const copy = { ...m, id: copyId(m.id, movesOf(m)), times: timesOf(m).filter((time) => !before.has(time.id)), isStarred: false };
      later.push(() => place(copy, [...out.values()].find((r) => keyOf(r) === keyOf(copy))?.id));
    } else {
      if (side === 'mine') { record.auf = m.auf; record.algorithm = m.algorithm; }
      record.times = mergeTimes(timesOf(b), timesOf(m), timesOf(t), timesOf(s));
    }
    place(record);
  }
  for (const m of unmatched) {
    const [b, s] = [inBase.get(m.id), inSent.get(m.id)];
    const onto = sameAs.get(m.id);
    const kept = b ? since(m, [b]) : m;
    if (!kept) continue;
    // Listed there already, and deleted: not listed again from here.
    if (!b && !s && onto === undefined && listed && untouched(m) && m.id.startsWith(PRESET_ID_PREFIX)) continue;
    place(kept, onto);
  }
  later.forEach((add) => add());

  // One star for each case: of the side that moved it; both, the one starred later.
  const starred = (list: readonly Item[]) => new Map(list.filter((r) => r.isStarred === true).map((r) => [text(r[caseField]), r]));
  const stars = { base: starred(base), mine: starred(mine), theirs: starred(theirs), sent: starred(sent) };
  const star = new Map<string, string>();
  const first = new Map<string, string>();
  for (const record of out.values()) if (!first.has(text(record[caseField]))) first.set(text(record[caseField]), record.id);
  for (const [caseId, fallback] of first) {
    const [m, t] = [stars.mine.get(caseId), stars.theirs.get(caseId)];
    const idOf = (record: Item | undefined) => record && (sameAs.get(record.id) ?? record.id);
    const mineId = idOf(m);
    const side = changedBy({ base: idOf(stars.base.get(caseId)), mine: mineId, theirs: t?.id, sent: sent.length > 0 ? { value: idOf(stars.sent.get(caseId)) } : null });
    // A star given as the presets were listed is nobody's choice.
    const at = (record: Item | undefined) => (record && record.updatedAt !== record.createdAt ? text(record.updatedAt) : '');
    const mineFirst = side === 'mine' || (side === 'both' && at(m) > at(t));
    const choice = (mineFirst ? [mineId, t?.id] : [t?.id, mineId]).find((id) => id !== undefined && text(out.get(id)?.[caseField]) === caseId);
    star.set(caseId, choice ?? fallback);
  }
  // A time is in one place only, whatever was matched above.
  const seen = new Set<string>();
  return [...out.values()].map((record) => {
    const times = timesOf(record).filter(({ id }) => !seen.has(id) && !!seen.add(id));
    const next: Item = { ...record, times, isStarred: star.get(text(record[caseField])) === record.id };
    // Everything was cleared there: the presets are listed anew beside what was made here.
    if (listedAgain) delete next.v;
    return next;
  });
}

const idsOf = (selection: Item | undefined) => (Array.isArray(selection?.ids) ? (selection.ids as unknown[]).filter((id) => typeof id === 'string') : []);
const casesOf = (selection: Item | undefined) => [...idsOf(selection)].sort();
/**
 * A label's cases, each on its own: given it on either side, it has it; taken
 * off on either, it does not. One it had, taken off in what was sent and given
 * back since (Deselect all, undone), is gone from theirs by that alone: it has it.
 */
function mergeCases({ base, mine, theirs, sent }: Record<'base' | 'mine' | 'theirs', Item | undefined> & { sent: (Item | undefined)[] }): string[] {
  const [b, m, t] = [base, mine, theirs].map((label) => new Set(idsOf(label)));
  const s = sent.filter((label) => label !== undefined).map((label) => new Set(idsOf(label)));
  return [...[...t].filter((id) => m.has(id) || !(b.has(id) || s.some((had) => had.has(id)))), ...[...m].filter((id) => !t.has(id) && (!b.has(id) || s.some((had) => !had.has(id))))];
}
/** Labels (docs/case-labels.md). Learning and Learned are one of each, whatever an older version named them. */
function mergeSelections({ base, mine, theirs, sent }: { base: Item[]; mine: Item[]; theirs: Item[]; sent: Item[] }, unanswered: Item[]): Item[] {
  const [inBase, inMine, inTheirs, inSent] = [byId(base), byId(mine), byId(theirs), byId(sent)];
  // A label of one's own named Learning is not the built-in one, though its cases be the same.
  const alike = (a: Item, b: Item) => a.name === b.name && isBuiltIn(a.id) === isBuiltIn(b.id) && same(casesOf(a), casesOf(b));
  const out: Item[] = [];
  const add = (selection: Item) => {
    if (isBuiltIn(selection.id)) { out.push(selection); return; }
    // A name is one selection's: another of the same name gets the next free number.
    let name = text(selection.name);
    for (let n = 2; out.some((other) => !isBuiltIn(other.id) && other.name === name); n++) name = `${text(selection.name)} (${n})`;
    out.push({ ...selection, name });
  };
  const copies: Item[] = [];
  for (const t of theirs) {
    const m = inMine.get(t.id);
    const before = [inBase.get(t.id), inSent.get(t.id)].filter((item) => item !== undefined);
    if (!m) {
      if (before.every((b) => !alike(b, t))) add(t);
      continue;
    }
    const [b, s] = [inBase.get(t.id), inSent.get(t.id)];
    const label: Item = { ...t, ids: mergeCases({ base: b, mine: m, theirs: t, sent: [s, unanswered.find(({ id }) => id === t.id)] }) };
    for (const field of ['color', 'icon']) {
      // An older version drops a look with any label it saves: none is no change.
      const side = t[field] === undefined ? 'mine' : changedBy({ base: b?.[field], mine: m[field], theirs: t[field], sent: s && { value: s[field] } });
      if (side === 'mine' && m[field] !== undefined) label[field] = m[field];
    }
    const name = changedBy({ base: b?.name, mine: m.name, theirs: t.name, sent: s && { value: s.name } });
    if (name === 'mine') label.name = m.name;
    add(label);
    // Named differently on both sides: both stay, this side's beside theirs.
    if (name === 'both' && !isBuiltIn(t.id)) copies.push({ ...m, id: copyId(m.id, [m.name, casesOf(m)]) });
  }
  for (const m of mine) {
    if (inTheirs.has(m.id)) continue;
    const b = inBase.get(m.id);
    if (b && alike(b, m)) continue;
    if (!b && theirs.some((t) => !inMine.has(t.id) && !inBase.has(t.id) && !inSent.has(t.id) && alike(t, m))) continue;
    add(m);
  }
  for (const copy of copies) if (!out.some((other) => other.id === copy.id)) add(copy);
  return out;
}

// --- The document

/**
 * Whether theirs grew from what was sent: everything that save changed is
 * there. One part of it alone proves nothing, as another tab may have sent
 * that part; taken for proof, the rest would look deleted and be lost.
 */
function arrived(base: AccountData, sent: AccountData, theirs: AccountData): boolean {
  let changes = 0;
  const [before, there] = [stampsOf(base), stampsOf(theirs)];
  for (const [unit, stamp] of Object.entries(stampsOf(sent))) {
    if (stamp === before[unit]) continue;
    changes++;
    if ((there[unit] ?? '') < stamp) return false;
  }
  // A record without what grows by itself: its times are looked at one by one.
  const itself = (record: Item) => ({ ...record, times: undefined, updatedAt: undefined });
  for (const key of new Set([...Object.keys(sent), ...Object.keys(base)])) {
    if (key === SETTINGS_KEY || isWhole(key) || sent[key] === base[key]) continue;
    const [old, now, their] = [base, sent, theirs].map((data) => byId(items(data[key])));
    const timesIn = (list: Map<string, Item>) => new Set([...list.values()].flatMap(timesOf).map((time) => time.id));
    const [oldTimes, nowTimes, theirTimes] = [old, now, their].map(timesIn);
    for (const [id, item] of now) {
      const was = old.get(id);
      if (was && same(itself(was), itself(item))) continue;
      changes++;
      const is = their.get(id);
      if (!is || !same(itself(is), itself(item))) return false;
    }
    for (const id of old.keys()) if (!now.has(id)) { changes++; if (their.has(id)) return false; }
    for (const id of nowTimes) if (!oldTimes.has(id)) { changes++; if (!theirTimes.has(id)) return false; }
    for (const id of oldTimes) if (!nowTimes.has(id)) { changes++; if (theirTimes.has(id)) return false; }
  }
  return changes > 0;
}

/** One version of the account's data out of two, by the rules above. */
export function mergeAccountData({ base: from, mine, theirs, sent: unanswered = null, before = null, theirsAt = null }: Merge): AccountData {
  // Nothing changed here: theirs to the letter, so that loading it is no change to send.
  if (!unanswered && !before && !differs(from, mine)) return { ...theirs };
  const known = unanswered !== null && arrived(from, unanswered, theirs);
  const base = known ? unanswered : from;
  const sent = before ?? (known ? null : unanswered);
  const at = { base: stampsOf(base), mine: stampsOf(mine), theirs: stampsOf(theirs), sent: stampsOf(sent ?? {}) };
  const out: AccountData = {};
  const stamps: Stamps = {};
  const note = (unit: string, side: 'mine' | 'theirs') => {
    const stamp = at[side][unit] ?? (side === 'mine' ? undefined : theirsAt && at.mine[unit] ? theirsAt : undefined);
    if (stamp) stamps[unit] = stamp;
  };
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    if (key === SETTINGS_KEY) continue;
    // `before` says nothing of labels unchanged since: what was sent of them does.
    const isLabels = SELECTION_KEYS.has(key);
    const last = isLabels && before && unanswered && !known && before[key] === mine[key] ? unanswered : sent;
    const values = { base: base[key], mine: mine[key], theirs: theirs[key], sent: last && { value: last[key] } };
    const side = isWhole(key) ? chooseSide(key, values, at, theirsAt) : changedBy(values);
    if (isWhole(key)) note(key, side as 'mine' | 'theirs');
    let value: string | undefined;
    if (side === 'theirs') value = theirs[key];
    else if (side === 'mine') value = mine[key];
    else {
      // Not a list any more (never written so): the side that still is one.
      const readable = { mine: Array.isArray(parse(mine[key])), theirs: Array.isArray(parse(theirs[key])) };
      if (mine[key] !== undefined && !readable.mine) value = theirs[key] ?? mine[key];
      else if (theirs[key] !== undefined && !readable.theirs) value = mine[key];
      else {
        const lists = { base: items(base[key]), mine: items(mine[key]), theirs: items(theirs[key]), sent: items(last?.[key]) };
        value = JSON.stringify(key in ALGORITHM_KEYS
          ? mergeAlgorithms(ALGORITHM_KEYS[key], lists, theirs[key] === undefined && base[key] !== undefined)
          : TIME_KEYS.has(key) ? mergeTimes(lists.base, lists.mine, lists.theirs, lists.sent) : mergeSelections(lists, known ? [] : items(unanswered?.[key])));
      }
    }
    if (value !== undefined) out[key] = value;
  }
  if (mine[SETTINGS_KEY] !== undefined || theirs[SETTINGS_KEY] !== undefined) {
    const units = { base: unitsOf(settingsOf(base)), mine: unitsOf(settingsOf(mine)), theirs: unitsOf(settingsOf(theirs)), sent: sent && unitsOf(settingsOf(sent)) };
    const merged = new Map<string, unknown>();
    // A setting put back to its default has a note and no value.
    const noted = [at.theirs, at.mine].flatMap(Object.keys).filter((unit) => !(unit in theirs) && !(unit in mine));
    for (const unit of new Set([...units.theirs.keys(), ...units.mine.keys(), ...units.base.keys(), ...noted])) {
      const of = (from: Map<string, unknown>) => chosen(unit, from.get(unit));
      const side = chooseSide(unit, { base: of(units.base), mine: of(units.mine), theirs: of(units.theirs), sent: units.sent && { value: of(units.sent) } }, at, theirsAt);
      merged.set(unit, units[side].get(unit) ?? (same(of(units.mine), of(units.theirs)) ? units.mine.get(unit) : undefined));
      note(unit, side);
    }
    const settings = fromUnits(merged);
    out[SETTINGS_KEY] = JSON.stringify(Object.keys(stamps).length > 0 ? { ...settings, at: stamps } : settings);
  }
  // The same content in another order is no change either: as it was written there, or here.
  const reordered = (a: string | undefined, b: string) => {
    if (a === undefined || a === b || a.length !== b.length) return a === b;
    const content = parse(a);
    return content !== undefined && same(content, parse(b));
  };
  for (const [key, value] of Object.entries(out)) {
    if (reordered(theirs[key], value)) out[key] = theirs[key];
    else if (reordered(mine[key], value)) out[key] = mine[key];
  }
  return out;
}

/** Whether anything differs between two versions. */
export const differs = (a: AccountData, b: AccountData): boolean =>
  a !== b && [...new Set([...Object.keys(a), ...Object.keys(b)])].some((key) => a[key] !== b[key]);

/**
 * Only what changed, to wait on a device its user has left: what is the same
 * in every version given goes from all of them. Merging them later gives what
 * merging the whole versions would.
 */
export function onlyChanges<T extends readonly (AccountData | null)[]>(...versions: T): T {
  const present = versions.filter((data): data is AccountData => data !== null);
  const out = versions.map((data) => (data ? {} as AccountData : null));
  for (const key of new Set(present.flatMap((data) => Object.keys(data)))) {
    // The same value chosen again is a change too, by its note.
    if (present.every((data) => data[key] === present[0][key] && (!isWhole(key) || stampsOf(data)[key] === stampsOf(present[0])[key]))) continue;
    const put = (each: (data: AccountData) => string | undefined) => versions.forEach((data, i) => {
      const value = data && data[key] !== undefined ? each(data) : undefined;
      if (value !== undefined) out[i]![key] = value;
    });
    if (key === SETTINGS_KEY) {
      const all = present.map((data) => ({ units: unitsOf(settingsOf(data)), at: stampsOf(data) }));
      const names = new Set(all.flatMap(({ units, at }) => [...units.keys(), ...Object.keys(at)]));
      const changed = new Set([...names].filter((unit) => !all.every(({ units, at }) => same(units.get(unit), all[0].units.get(unit)) && at[unit] === all[0].at[unit])));
      put((data) => {
        const at = Object.fromEntries(Object.entries(stampsOf(data)).filter(([unit]) => changed.has(unit)));
        const settings = fromUnits(new Map([...unitsOf(settingsOf(data))].filter(([unit]) => changed.has(unit))));
        return JSON.stringify(Object.keys(at).length > 0 ? { ...settings, at } : settings);
      });
    } else if (isWhole(key)) put((data) => data[key]);
    else {
      const all = present.map((data) => byId(items(data[key])));
      const everywhere = (id: string, of: (list: Map<string, Item>) => unknown) => all.every((list) => list.has(id) && same(of(list), of(all[0])));
      const changed = (item: Item) => !everywhere(item.id, (list) => list.get(item.id));
      // Where a case's algorithms changed, which one is starred is part of it.
      const caseField = ALGORITHM_KEYS[key];
      const cases = new Set(caseField ? present.flatMap((data) => items(data[key]).filter(changed).map((item) => item[caseField])) : []);
      const starred = (item: Item) => item.isStarred === true && cases.has(item[caseField]);
      put((data) => JSON.stringify(items(data[key]).filter((item) => changed(item) || starred(item)).map((item) => {
        if (!Array.isArray(item.times)) return item;
        const lists = all.map((list) => new Set(timesOf(list.get(item.id)).map((time) => time.id)));
        return { ...item, times: timesOf(item).filter((time) => !lists.every((ids) => ids.has(time.id))) };
      })));
    }
  }
  return out as unknown as T;
}

/** The changes from `base` to `mine` put into a guest's data, without the account's notes of when. */
export function intoGuest(base: AccountData, mine: AccountData, guest: AccountData): AccountData {
  const merged = mergeAccountData({ base, mine, theirs: guest });
  if (merged[SETTINGS_KEY] !== undefined) {
    const settings = settingsOf(merged);
    delete settings.at;
    if (Object.keys(settings).length === 0 && guest[SETTINGS_KEY] === undefined) delete merged[SETTINGS_KEY];
    else merged[SETTINGS_KEY] = JSON.stringify(settings);
  }
  return merged;
}
