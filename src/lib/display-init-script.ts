import { ACCOUNT_CHOICE_ATTRIBUTE, ACCOUNT_CHOICE_KEY } from '@/lib/account-choice';
import { ALL_CASES, VIEW_KEY } from '@/lib/case-view-store';
import { DISPLAY_HINT_KEY, LOCALE_OFFER_ATTRIBUTE, LOCALE_OFFER_CLOSED_KEY, LOCALE_PENDING_ATTRIBUTE, OWN_DATA_ATTRIBUTE } from '@/lib/display-hint';
import { LOCALES, WORDS_FOLDER, WORDS_GLOBAL } from '@/i18n/locales';
import { PATH_LOCALES, PATH_SEGMENTS } from '@/i18n/path-locales';

// Guest settings as the browser keeps them (practice-settings-store and
// locale-store), read only when no hint has been written yet, i.e. on the
// first load after this script shipped.
const GUEST_SETTINGS_KEY = 'pll-app:practice-settings:v1';
const GUEST_LOCALE_KEY = 'pll-app:locale:v1';
// The guest algorithm lists (storage.ts, oll-storage.ts, f2l-storage.ts).
const GUEST_ALGORITHM_KEYS = {
  pll: 'pll-app:algorithms:v1',
  oll: 'pll-app:oll-algorithms:v1',
  f2l: 'pll-app:f2l-algorithms:v1',
};
// What else a list's cards follow: the cases selected and the labels (the
// *-random-selection and *-selection-presets stores; which of them it shows,
// VIEW_KEY), and how the cube is drawn (practice-settings-store, and the keys
// it read before it, all of them).
const GUEST_LIST_KEYS = {
  pll: ['pll-app:pll-random-selection:v1', 'pll-app:pll-selection-presets:v1', 'pll-app:pll-trainer-settings:v1'],
  oll: ['pll-app:oll-random-selection:v1', 'pll-app:oll-selection-presets:v1', 'pll-app:oll-trainer-settings:v1'],
  f2l: ['pll-app:f2l-random-selection:v1', 'pll-app:f2l-selection-presets:v1',
    'pll-app:f2l-scramble-settings:v1', 'pll-app:f2l-auf-display:v1', 'pll-app:f2l-trainer-mode:v1'],
};

// The files with each language's words (i18n/word-files.ts), named by next.config.ts.
const WORD_FILES = process.env.WORD_FILES ?? '{}';
// On Vercel every file's URL ends in the deployment's id, as Next.js writes its own.
const FILE_QUERY = process.env.WORD_FILES_QUERY ?? '';

/**
 * Runs in <head> before the first paint (the pages are prerendered, in
 * English and without a theme). Sets <html data-theme> from the theme last
 * shown on this device, else the guest setting, else the system; sets
 * <html lang> the same way, falling back to the browser language like the
 * locale store (localeForLanguage). A page under /ja, /vi... (lib/locale-path.ts)
 * is prerendered in that language and shown in it unless another is
 * chosen in the guest settings (LocaleUrl then moves to that one's page);
 * with none chosen and a browser in another language, the line offering it
 * (LocaleOffer) has its place kept.
 * So has the line of a new account whose start is not chosen yet (AccountChoice).
 * When the language is not the one prerendered, the prerendered text is
 * hidden until the client has rendered it in the right language (HtmlLang
 * removes the attribute), with a timeout so a failed script never leaves the
 * page blank.
 *
 * Begins to fetch the words the page is written in and those it is to be
 * shown in (i18n/words.ts), beside the scripts that will ask for them.
 *
 * On a case's page, which is drawn as a new list has it until the session is
 * known (CaseDetail, AccountBoundary), sets OWN_DATA_ATTRIBUTE when this
 * device may show it otherwise: a session (Supabase's `sb-` key), a list of
 * that practice's algorithms, or the AUF drawn other than on the cube. The
 * preview then stays hidden, so no one sees it change. A list (/pll, /oll,
 * /f2l) is drawn the same way, and also follows the cases selected, the
 * labels and any practice setting, so any of them counts too.
 */
export const DISPLAY_INIT_SCRIPT = `(function () {
  var d = document.documentElement;
  var folders = ${JSON.stringify(Object.fromEntries(PATH_LOCALES.map((locale) => [PATH_SEGMENTS[locale], locale])))};
  var prefix = /^\\/(${PATH_LOCALES.map((locale) => PATH_SEGMENTS[locale]).join('|')})(?=\\/|$)/.exec(location.pathname);
  var path = prefix ? location.pathname.slice(prefix[0].length) || '/' : location.pathname;
  function browserLocale() {
    var lang = (navigator.language || '').toLowerCase();
    return /^ja/.test(lang) ? 'ja' : /^es/.test(lang) ? 'es'
      : /^vi/.test(lang) ? 'vi' : /^fr/.test(lang) ? 'fr' : /^th(-|$)/.test(lang) ? 'th' : /^de(-|$)/.test(lang) ? 'de'
      : /^zh(-|$)/.test(lang) ? (/-hans\\b/.test(lang) || !/-(hant|tw|hk|mo)\\b/.test(lang) ? 'zh-Hans' : 'zh-Hant') : 'en';
  }
  var words = window[${JSON.stringify(WORDS_GLOBAL)}] = { files: ${WORD_FILES}, query: ${JSON.stringify(FILE_QUERY)}, here: {}, coming: {} };
  function fetchWords(locale) {
    var file = words.files[locale];
    if (!file || words.coming[locale]) return;
    words.coming[locale] = fetch(${JSON.stringify(WORDS_FOLDER)} + file.words + '.json' + words.query).then(function (response) {
      if (!response.ok) throw new Error(file.words + ': ' + response.status);
      return response.json();
    }).then(function (all) { return words.here[locale] = all; });
    words.coming[locale].catch(function () {});
  }
  try { if (localStorage.getItem(${JSON.stringify(ACCOUNT_CHOICE_KEY)}) !== null) d.setAttribute(${JSON.stringify(ACCOUNT_CHOICE_ATTRIBUTE)}, ''); } catch (e) {}
  var page = prefix ? folders[prefix[1]] : 'en';
  fetchWords(page);
  try {
    var hint = {};
    try { hint = JSON.parse(localStorage.getItem(${JSON.stringify(DISPLAY_HINT_KEY)}) || '{}') || {}; } catch (e) {}
    var theme = hint.theme;
    if (!theme) { try { theme = (JSON.parse(localStorage.getItem(${JSON.stringify(GUEST_SETTINGS_KEY)}) || '{}') || {}).colorTheme; } catch (e) {} }
    var dark = theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    d.setAttribute('data-theme', dark ? 'dark' : 'light');
    var locales = ${JSON.stringify(LOCALES)};
    var locale = prefix ? null : hint.locale;
    if (locales.indexOf(locale) < 0) { try { locale = localStorage.getItem(${JSON.stringify(GUEST_LOCALE_KEY)}); } catch (e) {} }
    if (prefix && locales.indexOf(locale) < 0) {
      locale = page;
      if (browserLocale() !== page && localStorage.getItem(${JSON.stringify(LOCALE_OFFER_CLOSED_KEY)}) === null) d.setAttribute(${JSON.stringify(LOCALE_OFFER_ATTRIBUTE)}, '');
    }
    if (locales.indexOf(locale) < 0) locale = browserLocale();
    d.lang = locale;
    fetchWords(locale);
    if (locale !== page) {
      d.setAttribute(${JSON.stringify(LOCALE_PENDING_ATTRIBUTE)}, '');
      setTimeout(function () { d.removeAttribute(${JSON.stringify(LOCALE_PENDING_ATTRIBUTE)}); }, 3000);
    }
  } catch (e) {
    d.removeAttribute(${JSON.stringify(LOCALE_PENDING_ATTRIBUTE)});
  }
  var c = /^\\/(pll|oll|f2l)\\/(?!random\\/?$)[^/]+\\/?$/.exec(path);
  var l = /^\\/(pll|oll|f2l)\\/?$/.exec(path);
  if (l) {
    try {
      var keys = [${JSON.stringify(GUEST_ALGORITHM_KEYS)}[l[1]], ${JSON.stringify(GUEST_SETTINGS_KEY)}].concat(${JSON.stringify(GUEST_LIST_KEYS)}[l[1]]);
      var mine = false;
      for (var j = 0; !mine && j < keys.length; j++) mine = localStorage.getItem(keys[j]) !== null;
      var view = mine ? '' : (JSON.parse(localStorage.getItem(${JSON.stringify(VIEW_KEY)}) || '{}') || {})[l[1]];
      if (view && view !== ${JSON.stringify(ALL_CASES)}) mine = true;
      for (var k = 0; !mine && k < localStorage.length; k++) mine = String(localStorage.key(k)).indexOf('sb-') === 0;
    } catch (e) { mine = true; }
    if (mine) d.setAttribute(${JSON.stringify(OWN_DATA_ATTRIBUTE)}, '');
  }
  if (c) {
    try {
      var own = localStorage.getItem(${JSON.stringify(GUEST_ALGORITHM_KEYS)}[c[1]]) !== null;
      for (var i = 0; !own && i < localStorage.length; i++) own = String(localStorage.key(i)).indexOf('sb-') === 0;
      var s = JSON.parse(localStorage.getItem(${JSON.stringify(GUEST_SETTINGS_KEY)}) || '{}') || {};
      var auf = (s.aufDisplays && s.aufDisplays[c[1]]) || s.aufDisplay;
      if (auf && auf !== 'cube') own = true;
    } catch (e) { own = true; }
    if (own) d.setAttribute(${JSON.stringify(OWN_DATA_ATTRIBUTE)}, '');
  }
})();`;
