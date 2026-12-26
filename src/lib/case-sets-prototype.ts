// The case sets' open choices, for trying them on this branch: set in a
// small panel (CaseSetsPrototype), kept on this device. Goes when they are made.

export interface SetsPrototype {
  /** What a set is called. */
  word: 'set' | 'label' | 'list';
  /** How a list's set is chosen: a row of chips under the header, or a pull-down in it. */
  picker: 'chips' | 'menu';
  /** A card's marks: the icon in its colour, or white on a disc. */
  marks: 'icon' | 'disc';
}
export const SETS_PROTOTYPE_KEY = 'cfop:case-sets-prototype:v1';
export const SETS_PROTOTYPE_DEFAULT: SetsPrototype = { word: 'set', picker: 'chips', marks: 'icon' };
const MENU_ATTRIBUTE = 'data-sets-menu';
/** Before the first paint: with the pull-down, a list keeps no room for the chips (CaseSetBar). */
export const SETS_PROTOTYPE_SCRIPT = `try{if(JSON.parse(localStorage.getItem('${SETS_PROTOTYPE_KEY}')).picker==='menu')document.documentElement.setAttribute('${MENU_ATTRIBUTE}','')}catch(e){}`;

let value: SetsPrototype | null = null;
const listeners = new Set<() => void>();
function read(): SetsPrototype {
  try { return { ...SETS_PROTOTYPE_DEFAULT, ...JSON.parse(localStorage.getItem(SETS_PROTOTYPE_KEY) ?? '{}') as Partial<SetsPrototype> }; } catch { return SETS_PROTOTYPE_DEFAULT; }
}
export const getSetsPrototype = () => (typeof window === 'undefined' ? SETS_PROTOTYPE_DEFAULT : value ??= read());
export const getServerSetsPrototype = () => SETS_PROTOTYPE_DEFAULT;
export function setSetsPrototype(change: Partial<SetsPrototype>) {
  value = { ...getSetsPrototype(), ...change };
  document.documentElement.toggleAttribute(MENU_ATTRIBUTE, value.picker === 'menu');
  try { localStorage.setItem(SETS_PROTOTYPE_KEY, JSON.stringify(value)); } catch { /* For this visit only. */ }
  listeners.forEach((listener) => listener());
}
export function subscribeSetsPrototype(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
