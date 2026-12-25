// What the contact form can offer to send besides the message: the latest
// errors on this page and the pages open before the form. Kept in memory
// only, for this page load; nothing is stored or sent unless the person
// sends an inquiry with the device details on (the form shows them first).

import { withoutShareLinkIds } from '@/lib/share-link/share-link';

const ERRORS_KEPT = 5;
const PAGES_KEPT = 4;
const errors: string[] = [];
const pages: string[] = [];
let started = false;

function errorText(error: unknown, fallback = ''): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === 'string') return error;
  return fallback;
}

function keep(text: string) {
  const line = text.trim().replace(/\s+/g, ' ').slice(0, 300);
  if (!line || errors.at(-1) === line) return;
  errors.push(line);
  if (errors.length > ERRORS_KEPT) errors.shift();
}

export function startSupportTrail() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('error', (event) => keep(errorText(event.error, event.message)));
  window.addEventListener('unhandledrejection', (event) => keep(errorText(event.reason)));
}

/** The page shown, as a path (no query or hash: they can carry record IDs and tokens; no short link's id). */
export function notePage(path: string) {
  const page = withoutShareLinkIds(path.replace(/[?#].*$/, '').replace(/(.)\/+$/, '$1'));
  if (!page || pages.at(-1) === page) return;
  pages.push(page);
  if (pages.length > PAGES_KEPT) pages.shift();
}

/** The errors as they happened (not yet redacted) and the pages before `current`. */
export function supportTrail(current: string): { errors: string[]; pages: string[] } {
  const page = current.replace(/(.)\/+$/, '$1');
  const before = pages.at(-1) === page ? pages.slice(0, -1) : pages.slice();
  return { errors: errors.slice(), pages: before.slice(-3) };
}
