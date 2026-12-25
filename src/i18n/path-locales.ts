// The languages with pages of their own, /<language>/pll beside /pll
// (lib/locale-path.ts, docs/i18n.md): the one list that the routes, the
// links, the head script, the sitemap, hreflang and the headers go by. To
// add one, add it here and write its words (page-words.ts). No imports, as
// next.config.ts reads it too.
export const PATH_LOCALES = ['ja', 'vi', 'fr'] as const;

export type PathLocale = (typeof PATH_LOCALES)[number];

export const isPathLocale = (value: string): value is PathLocale => (PATH_LOCALES as readonly string[]).includes(value);
