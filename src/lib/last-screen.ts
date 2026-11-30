/**
 * The iOS app opens where it was left (TrainerViewController reads this key
 * from Preferences before the web view loads). Kept are pages that read the
 * same when opened afresh; a page that only means something within what was
 * going on, or needs its query, gives way to the one before it.
 */
export const LAST_SCREEN_KEY = 'cfop:last-screen:v1';

export function restorablePath(pathname: string): string {
  let path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (!/^\/[A-Za-z0-9/_-]*$/.test(path)) return '/';
  // The top page with its dialog, and the old redirect.
  if (path === '/account' || path === '/random') return '/';
  // A practice's session is the one going on: its practice.
  path = path.replace(/\/session$/, '');
  // An algorithm's practice (?alg=) and one solve (?id=): their case and records.
  if (/^\/(pll|oll|f2l)\/[^/]+\/practice$/.test(path)) return path.replace(/\/practice$/, '');
  if (/^\/solve\/[^/]+\/records\/detail$/.test(path)) return path.replace(/\/detail$/, '');
  return path;
}
