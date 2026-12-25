// Short share links (docs/share-links.md): a solve's or practice attempt's
// link whose long form (/s?d=<data>, solve-link.ts) is over LONG_LINK
// characters is kept in the database when Share is pressed, under an id the
// database makes from the data, and given as https://cfop.app/s/ab3dE9xK.
// This file is what the app, the server and the analytics share: no React,
// nothing heavy.

/** A link longer than this (written on cfop.app) is shortened; a solve timed by hand stays as it is. */
export const LONG_LINK = 60;
const LONG_FORM = 'https://cfop.app/s?d=';
/** An id: 8 characters without 0, O, I and l, more only where two links' would be the same. */
const ID = /^[1-9A-HJ-NP-Za-km-z]{8,21}$/;

export const isShareLinkId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
export const shareLinkPath = (id: string) => `${SHARED_PAGE}/${id}`;
/** Whether a link with this data is long enough to be shortened. */
export const isLongLink = (data: string) => LONG_FORM.length + data.length > LONG_LINK;

/** A shared link's page (solve-link.ts's SOLVE_LINK_PATH, here so a page does not load the link's code for it). */
export const SHARED_PAGE = '/s';
/** Whether a path is a shared link's: /s?d=…, or a short link's /s/<id>. */
export const isSharedPage = (path: string) => path === SHARED_PAGE || path.startsWith(`${SHARED_PAGE}/`);

const LINK_PATH = /((?:^|[\s"'`(=<])(?:[a-z][a-z.+-]*:\/\/[^\s/?#"'`]+)?\/(?:s|api\/solve-card))(?:\/[^\s/?#"'`)<>]+|\?d=[^\s#"'`)<>]*)/gi;
/**
 * A text with every shared link in it, short or long (the id is made from
 * the data), cut to its page, /s, and its card image's address to its path:
 * what is sent to analytics and with an inquiry never names a shared solve.
 */
export const withoutShareLinkIds = (text: string) => (/\/(?:s|solve-card)[/?]/i.test(text) ? text.replace(LINK_PATH, '$1') : text);
