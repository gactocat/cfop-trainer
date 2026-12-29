// The page's place while a developer note is written. On an iPhone the
// keyboard moves the page to bring the comment's box in sight, and Safari
// mostly leaves it there when the keyboard goes: the part chosen was then
// elsewhere than its outline, and the page than where it was read.

/** The keyboard takes none of the window (nor does it while the window is smaller for pinching). */
const keyboardGone = (view: VisualViewport) => view.height * view.scale >= window.innerHeight - 1;

/**
 * Notes where the page is, and puts it back there each time the keyboard has
 * gone. `letGo` ends it, after the keyboard's last leaving where it is still
 * there; a press before that leaves the page to who pressed.
 */
export function holdPage(): { letGo: () => void } {
  const view = window.visualViewport;
  if (!view) return { letGo: () => {} };
  const { scrollX, scrollY } = window;
  const { pathname } = window.location;
  let ending = false;
  const end = () => {
    view.removeEventListener('resize', onResize);
    window.removeEventListener('pointerdown', end, true);
  };
  const onResize = () => {
    if (!keyboardGone(view)) return;
    if (window.location.pathname === pathname) window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
    if (ending) end();
  };
  view.addEventListener('resize', onResize);
  return {
    letGo: () => {
      if (keyboardGone(view)) { end(); return; }
      ending = true;
      window.addEventListener('pointerdown', end, true);
    },
  };
}
