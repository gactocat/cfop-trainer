// While a drill's beat runs, its sounds play through the iPhone's silent
// switch: the page's audio session is put in the playback category, which
// (as any music app does) stops music playing from another app. Where the
// Audio Session API is (Safari and WKWebView from iOS 16.4) that is
// `navigator.audioSession.type = 'playback'`; on an older iOS a silent,
// looping media element does the same, as media elements play in that
// category and take the page's Web Audio with them. Web Audio still
// schedules every beat (lib/drills/metronome.ts). Held only while a run's
// beat is on and the page is shown; released, the session is put back
// exactly as it was and the element is stopped and let go.

type SessionType = string;
interface AudioSessionLike { type: SessionType }

const session = (): AudioSessionLike | null =>
  typeof navigator !== 'undefined' ? (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession ?? null : null;

/** iOS's WebKit, where the silent switch mutes Web Audio (an iPad asks as a Mac with touch). */
function appleTouch(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

let holds = 0;
/** The session's type before it was set, while it is set. */
let previous: SessionType | null = null;
let element: HTMLAudioElement | null = null;
let elementUrl: string | null = null;
let watching = false;

/** One second of silence as a WAV (8 kHz, 8-bit: 128 is silence), made here rather than shipped. */
function silentWav(): string {
  const rate = 8000;
  const bytes = new Uint8Array(44 + rate);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + rate, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, rate, true);
  bytes.fill(128, 44);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

function startElement() {
  if (!element) {
    elementUrl = silentWav();
    element = document.createElement('audio');
    element.loop = true;
    element.preload = 'auto';
    element.setAttribute('playsinline', '');
    element.setAttribute('x-webkit-airplay', 'deny');
    element.disableRemotePlayback = true;
    element.src = elementUrl;
  }
  // Refused without a press in Safari: tried again on the next press (pressPlayback).
  if (element.paused) void element.play().catch(() => {});
}

function stopElement() {
  if (!element) return;
  element.pause();
  element.removeAttribute('src');
  element.load();
  element = null;
  if (elementUrl) URL.revokeObjectURL(elementUrl);
  elementUrl = null;
}

/** On while held and shown, off otherwise (and as the page goes). */
function apply(event?: Event) {
  const on = holds > 0 && typeof document !== 'undefined' && !document.hidden && event?.type !== 'pagehide';
  const api = session();
  if (api) {
    if (on && previous === null) {
      previous = api.type;
      api.type = 'playback';
    } else if (!on && previous !== null) {
      api.type = previous;
      previous = null;
    }
    return;
  }
  if (!appleTouch()) return;
  if (on) startElement();
  else stopElement();
}

function watch(on: boolean) {
  if (typeof document === 'undefined' || watching === on) return;
  watching = on;
  const method = on ? 'addEventListener' : 'removeEventListener';
  document[method]('visibilitychange', apply);
  window[method]('pagehide', apply);
  window[method]('pageshow', apply);
}

/** Play through the silent switch until the returned release is called (once). */
export function holdPlayback(): () => void {
  holds++;
  watch(true);
  apply();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds--;
    if (holds === 0) watch(false);
    apply();
  };
}

/** A press while held: the media element's play() needs one in Safari. */
export function pressPlayback() {
  if (holds > 0) apply();
}
