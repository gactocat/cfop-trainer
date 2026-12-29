// SAMPLE: the search for testers of the Android app, not decided yet. Shown
// on Android only, by one attribute on <html> that a head script sets before
// the first paint, so nothing on the page moves; globals.css hides what it
// does not name:
//   device  this is an Android device (the test's page then leaves out its note)
//   top     the card near the top of the top page, until it is closed
//   end     the notice in place of the App Store's badge
// The iOS app has neither the script nor the notices.

/** The Google Group's address, here alone. Null until there is one: the page's button then says it is a sample. */
export const TESTER_GROUP_URL: string | null = null;
/** The page about the test. */
export const ANDROID_PAGE = '/android';

const ATTRIBUTE = 'data-android-testers';
/** The card at the top was closed, kept on this device only. */
const CLOSED_KEY = 'cfop:android-testers-closed:v1';

// --- The sample's switches; the real one has none of this: it shows on Android, in the places chosen.
const SAMPLE_KEY = 'cfop:android-testers-sample:v1';
const APPLY = '__androidTesters';
export type SamplePlace = 'top' | 'end' | 'both';
export interface Sample { place: SamplePlace; anyDevice: boolean }
const SAMPLE: Sample = { place: 'both', anyDevice: false };

/** In <head>: names what to show, and leaves the function there to be called again after a change. */
export const ANDROID_TESTERS_SCRIPT = `(window[${JSON.stringify(APPLY)}] = function () {
  var show = [];
  try {
    var sample = Object.assign(${JSON.stringify(SAMPLE)}, JSON.parse(localStorage.getItem(${JSON.stringify(SAMPLE_KEY)}) || '{}'));
    if (/Android/i.test(navigator.userAgent) || sample.anyDevice) {
      show.push('device');
      if (sample.place !== 'end' && localStorage.getItem(${JSON.stringify(CLOSED_KEY)}) === null) show.push('top');
      if (sample.place !== 'top') show.push('end');
    }
  } catch (e) {}
  document.documentElement.setAttribute(${JSON.stringify(ATTRIBUTE)}, show.join(' '));
})();`;

const apply = () => (window as unknown as Record<string, (() => void) | undefined>)[APPLY]?.();

/** Closes the card at the top, for good on this device. */
export function closeTopNotice() {
  try { localStorage.setItem(CLOSED_KEY, '1'); } catch { /* Private mode: shown again next time. */ }
  apply();
}

const listeners = new Set<() => void>();
let cached: Sample | null = null;
export const subscribeSample = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getSampleServer = (): Sample => SAMPLE;
export function getSample(): Sample {
  if (cached) return cached;
  try { cached = { ...SAMPLE, ...JSON.parse(localStorage.getItem(SAMPLE_KEY) ?? '{}') as Partial<Sample> }; } catch { cached = SAMPLE; }
  return cached;
}
/** A change of the sample's switches also brings a closed card back. */
export function setSample(patch: Partial<Sample>) {
  cached = { ...getSample(), ...patch };
  try {
    localStorage.setItem(SAMPLE_KEY, JSON.stringify(cached));
    localStorage.removeItem(CLOSED_KEY);
  } catch { /* Private mode: nothing kept. */ }
  apply();
  listeners.forEach((listener) => listener());
}
