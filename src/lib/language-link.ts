import { appPath } from '@/lib/locale-path';

let asked = false;

/**
 * Whether this document was opened by a language link (LanguageLinks): in a
 * new tab, or before the app was ready to take the press. Only such a link
 * leads from a page to the same page in another language with a document of
 * its own, so the referrer tells. Asked once per document, and not on a
 * reload or a step through history, whose referrer is the old one.
 */
export function openedByLanguageLink(pathname: string): boolean {
  if (asked) return false;
  asked = true;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (entry?.type !== 'navigate' || new URL(entry.name).pathname !== pathname || !document.referrer) return false;
  const from = new URL(document.referrer);
  return from.origin === location.origin && from.pathname !== pathname && appPath(from.pathname) === appPath(pathname);
}
