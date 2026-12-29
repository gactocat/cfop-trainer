// Whether a keyboard is likely, for what names a key on the screen (KeyHint,
// the `keyboard:` variant in globals.css). The web cannot ask. A computer is
// told by its main pointer, fine and able to hover, in CSS alone, so nothing
// changes as a page loads. An iPad always says coarse and no hover there,
// also with a trackpad (WebKit's WebPageIOS.mm, one for Safari and the app's
// WKWebView); any-hover and any-pointer tell of a mouse or a Pencil, not of
// keys. So on a touch device the first key pressed tells, until the next
// load. One typed into a field does not: the keyboard on the screen sends
// those too.

const TYPED_INTO = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Marks <html> with `data-keyboard` at the first key of a real keyboard; returns its stop. Once, from the root layout. */
export function watchKeyboard(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.isTrusted || (event.target instanceof Element && event.target.closest(TYPED_INTO))) return;
    document.documentElement.setAttribute('data-keyboard', '');
    stop();
  };
  const stop = () => window.removeEventListener('keydown', onKeyDown, true);
  window.addEventListener('keydown', onKeyDown, { capture: true, passive: true });
  return stop;
}
