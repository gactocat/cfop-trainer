// What was chosen or typed before React has the page. The HTML can be used as
// soon as it is drawn, but nothing hears it until the scripts are here and
// React has taken it over: on a slow device a language chosen at once was
// shown in the menu, then gone, a theme pressed did nothing, and a message
// typed into the contact form was wiped out. The head script notes the last
// choice in each menu (`Select`) and row of choices (`Segmented`) and the text
// of each field, and EarlyInput carries them out. Only those: what they set is
// the same whenever it is done, unlike a press on a switch or a button. Noted
// as it is made, not read from the control, whose value the browser may have
// put back itself; and at a menu's `input`, not its `change` just after: React
// takes the page over as it hears the first, and has put the menu back by the
// second.

const EARLY_INPUT = '__earlyInput';

type Control = HTMLSelectElement | HTMLTextAreaElement | HTMLInputElement | HTMLButtonElement;
interface EarlyInput {
  /** What was set, by its control, a row of choices' button by the row. */
  made: Map<Element, [control: Control, value: string]>;
  note: (event: Event) => void;
}

/** Runs in <head>, before anything can be pressed. */
export const EARLY_INPUT_SCRIPT = `(function () {
  var made = new Map();
  function note(event) {
    var typed = event.type === 'input';
    var control = event.target.closest && event.target.closest(typed ? 'select,textarea,input' : '[data-ui="Segmented"] button');
    if (control) made.set(typed ? control : control.parentNode, [control, control.value]);
  }
  window.${EARLY_INPUT} = { made: made, note: note };
  addEventListener('input', note, true);
  addEventListener('click', note, true);
})();`;

/** Does once more what was noted, now that it is heard, and notes no more. */
export function carryOutEarlyInput(): void {
  const early = (window as unknown as Record<string, EarlyInput | undefined>)[EARLY_INPUT];
  if (!early) return;
  delete (window as unknown as Record<string, unknown>)[EARLY_INPUT];
  window.removeEventListener('input', early.note, true);
  window.removeEventListener('click', early.note, true);
  for (const [control, value] of early.made.values()) {
    if (!control.isConnected) continue;
    if (control instanceof HTMLButtonElement) {
      if (control.getAttribute('aria-checked') !== 'true') control.click();
      continue;
    }
    // The element's own setter: React has put one over it, and takes a value set through that for its own.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')!.set!.call(control, value);
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  }
}
