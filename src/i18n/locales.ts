// The app's languages: small enough for everyone to download, unlike their
// words, of which a visitor gets one language's (words.ts).

export type Locale = 'en' | 'de' | 'es' | 'fr' | 'vi' | 'th' | 'ja' | 'zh-Hans' | 'zh-Hant';

// In the order every list of the languages shows them (the settings, Help
// texts): English first, then the others by their own names as Unicode sorts
// them: Deutsch, Español, Français, Tiếng Việt, ไทย, 日本語, 简体中文, 繁體中文. A new
// language takes its place by the same rule; nothing may depend on a language's
// position.
export const LOCALES: readonly Locale[] = ['en', 'de', 'es', 'fr', 'vi', 'th', 'ja', 'zh-Hans', 'zh-Hant'];

// Each language by its own name.
export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  ja: '日本語',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
};

/** Where the head script leaves the words it fetches (words.ts, display-init-script.ts). */
export const WORDS_GLOBAL = '__words';
/** Where the files with the words are (word-files.ts, public/sw.js). */
export const WORDS_FOLDER = '/_next/static/media/';

// The line a page in one language shows a browser in another (LocaleOffer),
// in the browser's: here, as that language's words are not fetched for it.
export const LOCALE_OFFER_WORDS: Record<Locale, { viewIn: string; close: string }> = {
  en: { viewIn: 'View in English', close: 'Close' },
  de: { viewIn: 'Auf Deutsch ansehen', close: 'Schließen' },
  es: { viewIn: 'Ver en español', close: 'Cerrar' },
  fr: { viewIn: 'Voir en français', close: 'Fermer' },
  vi: { viewIn: 'Xem bằng tiếng Việt', close: 'Đóng' },
  th: { viewIn: 'ดูเป็นภาษาไทย', close: 'ปิด' },
  ja: { viewIn: '日本語で見る', close: '閉じる' },
  'zh-Hans': { viewIn: '用简体中文查看', close: '关闭' },
  'zh-Hant': { viewIn: '以繁體中文檢視', close: '關閉' },
};
