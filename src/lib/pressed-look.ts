// The pressed look of a control (`data-pressed`, drawn by globals.css), and
// who asks for it: a finger or the mouse on it (lib/press-feedback.ts), or a
// move to another page it began that waits for the network
// (lib/move-under-way.ts), which keeps it after the finger has lifted.

/** What acts when pressed. Sliders, text boxes and selects keep their own looks. */
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="option"], [role="menuitem"]';
const ATTR = 'data-pressed';

/** What is kept pressed by the move under way. */
let kept: Element | null = null;

function disabled(control: Element): boolean {
  return control.matches(':disabled, [aria-disabled="true"], .press-none') || control.closest('.press-none, fieldset:disabled, [inert]') !== null;
}

/** The control a press on `target` acts on, null where none does or it shows no press. */
export function controlAt(target: Element | null | undefined): Element | null {
  const control = target?.closest?.(PRESSABLE);
  return control && !disabled(control) ? control : null;
}

/** Where a control's press is drawn. */
export function faceOf(control: Element): Element {
  if (control.hasAttribute('data-press-up')) return control.parentElement?.closest('[data-press-face]') ?? control;
  return control.querySelector('[data-press-face]') ?? control;
}

export function drawPress(face: Element) {
  face.setAttribute(ATTR, '');
}

/** The finger is off it: the look goes, unless a move keeps it. */
export function erasePress(face: Element) {
  if (face !== kept) face.removeAttribute(ATTR);
}

/** Keeps this control alone pressed until told otherwise; null: none. */
export function keepPress(control: Element | null) {
  const face = control && faceOf(control);
  if (face === kept) return;
  kept?.removeAttribute(ATTR);
  kept = face;
  if (face) drawPress(face);
}
