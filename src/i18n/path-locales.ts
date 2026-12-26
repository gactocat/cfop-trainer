// The languages with pages of their own, /ja/pll beside /pll
// (lib/locale-path.ts, docs/i18n.md): the one list that the routes, the
// links, the head script, the sitemap, hreflang and the headers go by, each
// with its folder in the URL. A language's code is its tag wherever it is
// named (lang, hreflang, Content-Language); only the URL has the folder:
// zh-Hans is under /zh-hans and zh-Hant under /zh-hant, neither under /zh. In LOCALES' order. To add one, add it here and write its words
// (page-words.ts). No imports, as next.config.ts reads it too.
export const PATH_SEGMENTS = { de: 'de', es: 'es', fr: 'fr', vi: 'vi', th: 'th', ja: 'ja', 'zh-Hans': 'zh-hans', 'zh-Hant': 'zh-hant' } as const;

export type PathLocale = keyof typeof PATH_SEGMENTS;
export type PathSegment = (typeof PATH_SEGMENTS)[PathLocale];

export const PATH_LOCALES = Object.keys(PATH_SEGMENTS) as readonly PathLocale[];

export const isPathLocale = (value: string): value is PathLocale => (PATH_LOCALES as readonly string[]).includes(value);

/** The language whose pages are under a folder: zh-Hans for "zh-hans". */
export function segmentLocale(segment: PathSegment): PathLocale;
export function segmentLocale(segment: string): PathLocale | undefined;
export function segmentLocale(segment: string): PathLocale | undefined {
  return PATH_LOCALES.find((locale) => PATH_SEGMENTS[locale] === segment);
}
