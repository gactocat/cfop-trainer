import { readStoredValue } from '@/lib/persistence';
import { createLocalStore } from '@/lib/local-store';
import { CUBE_COLOURS, fitsTop, holdingColours, type ColourHolding, type CubeColour, type CubeHolding } from '@/lib/smart-cube/holding';
import { defaultF2LSlot, isF2LSlotColours, isF2LSlotPlace, slotFor, type F2LSlot } from '@/lib/f2l-slot';
import { SOLVE_EVENTS, type SolveEvent } from '@/lib/solve/solve-record';
import { DEFAULT_INSPECTION_SECONDS, isInspectionSeconds, type InspectionSeconds } from '@/lib/solve/inspection';
import type { Practice } from '@/types/practice';

export type AufDisplay = 'cube' | 'prefix';

/** How long a result waits before the next case by itself: 1 to 3 seconds by half seconds. */
export const AUTO_NEXT_SECONDS = [1, 1.5, 2, 2.5, 3] as const;
export type AutoNextSeconds = (typeof AUTO_NEXT_SECONDS)[number];
export const DEFAULT_AUTO_NEXT_SECONDS: AutoNextSeconds = 2;
const isAutoNextSeconds = (value: unknown): value is AutoNextSeconds => AUTO_NEXT_SECONDS.includes(value as AutoNextSeconds);

export interface PracticeSettings {
  /**
   * The one AUF display from before each list had its own. Older versions
   * use it everywhere; a list without its own choice still follows it.
   */
  aufDisplay: AufDisplay;
  /**
   * Each list's AUF display, chosen while selecting its cases. Absent in
   * older versions, which drop it when they save, so the lists then follow
   * aufDisplay again.
   */
  aufDisplays?: Partial<Record<Practice, AufDisplay>>;
  /**
   * Which slot an F2L case's pair goes into (see f2l-slot.ts): its colours,
   * chosen on the list or in practice, and its place, chosen in practice.
   * Absent: the front-right slot of the Practice orientation. Older
   * versions drop it when they save.
   */
  f2lSlot?: F2LSlot;
  /**
   * The colour on top of each list's cube: its cards, case pages and
   * practice (F2L's cross is the colour opposite it, chosen as the bottom).
   * Absent for a list: the top of the Practice orientation, yellow or white,
   * kept on the device; any top is written for every list before that
   * orientation's top changes, so none changes by itself. Older versions
   * drop it when they save.
   */
  tops?: Partial<Record<Practice, CubeColour>>;
  trainerMode: 'standard' | 'inverse';
  randomAuf: boolean;
  /**
   * Start each case with its algorithm's AUF already turned. Overrides
   * randomAuf; absent in older versions, which then see randomAuf (false).
   */
  alignAuf?: boolean;
  /**
   * Light or dark, chosen. Absent: the system's, as older versions also
   * read it (they keep only 'light' and 'dark'), so choosing the system
   * takes the field away instead of writing a value they would not know.
   */
  colorTheme?: 'light' | 'dark';
  /**
   * Practice times recognition apart from the solve: from the case being
   * ready to the start (see the practice's screens). Off unless set, and
   * written only when on, so older versions (which drop it when they save,
   * turning it off again) see the settings they know.
   */
  measureRecognition?: boolean;
  /**
   * With a smart cube, the result goes on to the next case by itself after
   * autoNextSeconds (see AutoNext in the practice's screens). Written only
   * when on; the seconds are kept when it is turned off. Absent: off, 2 s.
   * Older versions drop both when they save.
   */
  autoNext?: boolean;
  autoNextSeconds?: AutoNextSeconds;
  /**
   * Solves from a scramble, per kind: how the cube is held for the scramble
   * and whether there is inspection. Absent in older versions, which drop it
   * when they save; each kind then starts again from its defaults.
   */
  solves?: Partial<Record<SolveEvent, Partial<SolveSettings>>>;
}

/**
 * `top` and `front` are how the cube is held for the scramble. The cross
 * colour is read from each solve. Versions before that read `top` and
 * `front` as the one holding for the scramble and the solve, with the cross
 * on the bottom; one version kept a `cross` colour beside them, which is
 * not read here and is left out when the settings are saved.
 */
export interface SolveSettings extends ColourHolding {
  inspection: boolean;
  /**
   * The inspection's length while it is on, kept when it is turned off.
   * Older versions do not read it and drop it when they save (back to 15).
   */
  inspectionSeconds: InspectionSeconds;
}

/** As the WCA scrambles and inspects: white top, green front, 15 seconds. */
export const DEFAULT_SOLVE_SETTINGS: SolveSettings = { top: 'white', front: 'green', inspection: true, inspectionSeconds: DEFAULT_INSPECTION_SECONDS };

/**
 * Before anything is saved: practice with setup, each case turned by its
 * algorithm's AUF already (randomAuf off for versions before alignAuf,
 * which read that as the AUF in the algorithm).
 */
export const DEFAULT_PRACTICE_SETTINGS: PracticeSettings = {
  aufDisplay: 'cube',
  trainerMode: 'inverse',
  randomAuf: false,
  alignAuf: true,
};

const PRACTICES: readonly Practice[] = ['f2l', 'oll', 'pll'];
const isAufDisplay = (value: unknown): value is AufDisplay => value === 'cube' || value === 'prefix';

function validAufDisplays(raw: unknown): Partial<Pick<PracticeSettings, 'aufDisplays'>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const value = raw as Record<string, unknown>;
  const lists = PRACTICES.filter((practice) => isAufDisplay(value[practice]));
  return lists.length
    ? { aufDisplays: Object.fromEntries(lists.map((practice) => [practice, value[practice]])) }
    : {};
}

const isColour = (value: unknown): value is CubeColour => CUBE_COLOURS.includes(value as CubeColour);

function validSolves(raw: unknown): Partial<Pick<PracticeSettings, 'solves'>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const value = raw as Record<string, Record<string, unknown> | null>;
  const solves: NonNullable<PracticeSettings['solves']> = {};
  for (const event of SOLVE_EVENTS) {
    const entry = value[event];
    if (typeof entry !== 'object' || entry === null) continue;
    const kept: Partial<SolveSettings> = {
      ...(isColour(entry.top) && isColour(entry.front) && fitsTop(entry.top, entry.front) ? { top: entry.top, front: entry.front } : {}),
      ...(typeof entry.inspection === 'boolean' ? { inspection: entry.inspection } : {}),
      ...(isInspectionSeconds(entry.inspectionSeconds) ? { inspectionSeconds: entry.inspectionSeconds } : {}),
    };
    if (Object.keys(kept).length) solves[event] = kept;
  }
  return Object.keys(solves).length ? { solves } : {};
}

function validTops(raw: unknown): Partial<Pick<PracticeSettings, 'tops'>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const value = raw as Record<string, unknown>;
  const lists = PRACTICES.filter((practice) => isColour(value[practice]));
  return lists.length ? { tops: Object.fromEntries(lists.map((practice) => [practice, value[practice]])) } : {};
}

function validF2LSlot(raw: unknown): Partial<Pick<PracticeSettings, 'f2lSlot'>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const { colours, place } = raw as Record<string, unknown>;
  return isF2LSlotColours(colours) && isF2LSlotPlace(place) ? { f2lSlot: { colours, place } } : {};
}

function validSettings(raw: unknown): Partial<PracticeSettings> {
  if (typeof raw !== 'object' || raw === null) return {};
  const value = raw as Partial<PracticeSettings>;
  return {
    ...(isAufDisplay(value.aufDisplay) ? { aufDisplay: value.aufDisplay } : {}),
    ...validAufDisplays(value.aufDisplays),
    ...validF2LSlot(value.f2lSlot),
    ...validTops(value.tops),
    ...(value.trainerMode === 'standard' || value.trainerMode === 'inverse' ? { trainerMode: value.trainerMode } : {}),
    ...(typeof value.randomAuf === 'boolean' ? { randomAuf: value.randomAuf } : {}),
    ...(typeof value.alignAuf === 'boolean' ? { alignAuf: value.alignAuf } : {}),
    ...(value.colorTheme === 'light' || value.colorTheme === 'dark' ? { colorTheme: value.colorTheme } : {}),
    ...(value.measureRecognition === true ? { measureRecognition: true } : {}),
    ...(value.autoNext === true ? { autoNext: true } : {}),
    ...(isAutoNextSeconds(value.autoNextSeconds) ? { autoNextSeconds: value.autoNextSeconds } : {}),
    ...validSolves(value.solves),
  };
}

/**
 * Saved settings over the defaults. A save always holds the AUF choice
 * (randomAuf, and alignAuf since it came); one from before alignAuf meant the
 * AUF random or in the algorithm, so it does not take the default's
 * pre-applied AUF. The defaults are for those who never saved any.
 */
function withDefaults(saved: Partial<PracticeSettings>): PracticeSettings {
  return { ...DEFAULT_PRACTICE_SETTINGS, ...('randomAuf' in saved ? { alignAuf: false } : {}), ...saved };
}

// Merge explicit legacy preferences field by field, preferring F2L, then OLL,
// then PLL. Old keys are left intact; future edits use only the shared key.
function readLegacySettings(): PracticeSettings {
  const read = (key: string): string | null => {
    try { return readStoredValue(key); } catch { return null; }
  };
  const readJSON = (key: string): unknown => {
    try { return JSON.parse(read(key) ?? 'null'); } catch { return null; }
  };
  const f2l = {
    ...validSettings(readJSON('pll-app:f2l-scramble-settings:v1')),
    ...validSettings({
      aufDisplay: read('pll-app:f2l-auf-display:v1'),
      trainerMode: read('pll-app:f2l-trainer-mode:v1'),
    }),
  };
  return withDefaults({
    ...validSettings(readJSON('pll-app:pll-trainer-settings:v1')),
    ...validSettings(readJSON('pll-app:oll-trainer-settings:v1')),
    ...f2l,
  });
}

const store = createLocalStore<PracticeSettings>(
  'pll-app:practice-settings:v1',
  DEFAULT_PRACTICE_SETTINGS,
  (raw) => withDefaults(validSettings(raw)),
  { missing: readLegacySettings },
);

export const { getSnapshot, getServerSnapshot, subscribe } = store;
export function update(patch: Partial<Omit<PracticeSettings, 'aufDisplays' | 'f2lSlot' | 'tops'>>): void {
  store.mutate((prev) => {
    const next = { ...prev, ...patch };
    return next.aufDisplay === prev.aufDisplay && next.trainerMode === prev.trainerMode &&
      next.randomAuf === prev.randomAuf && next.alignAuf === prev.alignAuf && next.colorTheme === prev.colorTheme ? prev : next;
  });
}

/** Time recognition apart in practice, or not (the field goes away when off). */
export function setMeasureRecognition(on: boolean): void {
  store.mutate((prev) => {
    if ((prev.measureRecognition === true) === on) return prev;
    const next = { ...prev };
    if (on) next.measureRecognition = true;
    else delete next.measureRecognition;
    return next;
  });
}

/** The seconds a result waits before the next case by itself, or null when it waits for Next. */
export const autoNextOf = (settings: Pick<PracticeSettings, 'autoNext' | 'autoNextSeconds'>): AutoNextSeconds | null =>
  settings.autoNext === true ? settings.autoNextSeconds ?? DEFAULT_AUTO_NEXT_SECONDS : null;

/** Go on to the next case by itself, or not (the field goes away when off). */
export function setAutoNext(on: boolean): void {
  store.mutate((prev) => {
    if ((prev.autoNext === true) === on) return prev;
    const next = { ...prev };
    if (on) next.autoNext = true;
    else delete next.autoNext;
    return next;
  });
}

/** How long a result waits before the next case by itself. */
export function setAutoNextSeconds(seconds: AutoNextSeconds): void {
  store.mutate((prev) => ((prev.autoNextSeconds ?? DEFAULT_AUTO_NEXT_SECONDS) === seconds ? prev : { ...prev, autoNextSeconds: seconds }));
}

/** How `practice`'s list, case pages and practice show the AUF. */
export function aufDisplayOf(settings: Pick<PracticeSettings, 'aufDisplay' | 'aufDisplays'>, practice: Practice): AufDisplay {
  return settings.aufDisplays?.[practice] ?? settings.aufDisplay;
}

/**
 * Choose one list's AUF display. The shared aufDisplay is left as it was,
 * so older versions keep showing what they showed before.
 */
export function setAufDisplay(practice: Practice, display: AufDisplay): void {
  store.mutate((prev) => aufDisplayOf(prev, practice) === display
    ? prev
    : { ...prev, aufDisplays: { ...prev.aufDisplays, [practice]: display } });
}

/** The colour on top of `practice`'s cube: its own, else the Practice orientation's (`holding`). */
export const topOf = (settings: Pick<PracticeSettings, 'tops'>, practice: Practice, holding: CubeHolding): CubeColour =>
  settings.tops?.[practice] ?? holdingColours(holding).top;

/**
 * Write every list's top as it is now (each its own, else the Practice
 * orientation's) and F2L's slot, so that a change of that orientation,
 * which may come next, changes none of them by itself.
 */
export function keepTops(holding: CubeHolding): void {
  store.mutate((prev) => PRACTICES.every((practice) => prev.tops?.[practice]) && prev.f2lSlot
    ? prev
    : {
      ...prev,
      tops: Object.fromEntries(PRACTICES.map((practice) => [practice, topOf(prev, practice, holding)])),
      f2lSlot: f2lSlotOf(prev, holding),
    });
}

/** Choose the colour on top of `practice`'s cube (F2L's is opposite the bottom chosen). */
export function setTop(practice: Practice, top: CubeColour, holding: CubeHolding): void {
  keepTops(holding);
  store.mutate((prev) => prev.tops?.[practice] === top ? prev : { ...prev, tops: { ...prev.tops, [practice]: top } });
}

/**
 * Which slot an F2L case's pair goes into, round F2L's top: the one chosen
 * (as a slot of that top, slotFor), else front-right of the Practice
 * orientation's front.
 */
export function f2lSlotOf(settings: Pick<PracticeSettings, 'f2lSlot' | 'tops'>, holding: CubeHolding): F2LSlot {
  const top = topOf(settings, 'f2l', holding);
  const own = settings.f2lSlot;
  return own ? { colours: slotFor(top, own.colours), place: own.place } : defaultF2LSlot(top, holdingColours(holding).front);
}

/** Choose the F2L slot's colours or place (the rest as `f2lSlotOf` gives it for this holding). */
export function setF2LSlot(patch: Partial<F2LSlot>, holding: CubeHolding): void {
  store.mutate((prev) => {
    const current = f2lSlotOf(prev, holding);
    const next = { ...current, ...patch };
    return next.colours === current.colours && next.place === current.place ? prev : { ...prev, f2lSlot: next };
  });
}

/**
 * One kind of solve's settings: its own choices, else white top and green
 * front for the scramble and inspection on for 15 seconds. A holding saved by versions
 * that solved in it is the scramble's.
 */
export function solveSettingsOf(settings: Pick<PracticeSettings, 'solves'>, event: SolveEvent): SolveSettings {
  const own = settings.solves?.[event];
  const d = DEFAULT_SOLVE_SETTINGS;
  return {
    ...(own?.top && own.front ? { top: own.top, front: own.front } : { top: d.top, front: d.front }),
    inspection: own?.inspection ?? d.inspection,
    inspectionSeconds: own?.inspectionSeconds ?? d.inspectionSeconds,
  };
}

/** Change one kind of solve's settings. A front colour that no longer fits the top is moved next to it. */
export function setSolveSettings(event: SolveEvent, current: SolveSettings, patch: Partial<SolveSettings>): void {
  const next = { ...current, ...patch };
  if (!fitsTop(next.top, next.front)) next.front = CUBE_COLOURS.find((colour) => fitsTop(next.top, colour))!;
  store.mutate((prev) => ({ ...prev, solves: { ...prev.solves, [event]: next } }));
}
