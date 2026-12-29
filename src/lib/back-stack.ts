// What Android's back button and gesture close before they go anywhere
// (android-back.ts): the dialogs, menus and bubbles open now, the last opened
// first; and whether a solve is being timed (its inspection too) or a finger
// holds to start, when back leaves no page. Kept on every platform, read on Android only.

/** How an open layer answers back: it closes, or (an app too old to use) the app is left. */
type Layer = { close: () => void } | 'leave';
const layers: Layer[] = [];

/** Notes something open over the page; call what it returns once it is closed. */
export function openLayer(layer: Layer): () => void {
  const own = layer === 'leave' ? layer : { ...layer };
  layers.push(own);
  return () => {
    const at = layers.lastIndexOf(own);
    if (at >= 0) layers.splice(at, 1);
  };
}

/** Closes what was opened last. `null`: nothing is open. */
export function closeTopLayer(): 'closed' | 'leave' | null {
  const top = layers.at(-1);
  if (!top) return null;
  if (top === 'leave') return 'leave';
  top.close();
  return 'closed';
}

let held = 0;
/** Holds back until what it returns is called: a solve timed, a finger on the timer. */
export function holdBack(): () => void {
  held += 1;
  let on = true;
  return () => {
    if (on) held -= 1;
    on = false;
  };
}
export const backHeld = () => held > 0;
