// A metronome for the F2L lookahead drill: a click each beat from Web Audio,
// scheduled a little ahead on the audio clock so it keeps time, and in the
// iOS app a light tap with it when asked (Haptics, timed by the page, so
// looser). Every beat is kept on the page's clock (performance.now()), as
// heard: the audio clock read through getOutputTimestamp, so the output's
// latency is in it. The drill scores the cube's moves against these.
//
// The audio context is not running at every start: a browser starts it only
// from a press, resume() settles later, and iOS suspends or interrupts it
// when the screen locks, the app goes to the background or another app takes
// the audio, and a context that says it runs may have stopped rendering
// (its clock still) after a silence. So the beats run on the page's clock
// while its clock does not move (lights and haptics only), it is woken on
// every press, on coming back and every second while a metronome waits for
// it, and the clicks join the same grid of beats as soon as its clock moves.

import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { isNativeApp } from '@/lib/native';
import { pressPlayback } from '@/lib/drills/playback-session';

const LOOKAHEAD_S = 0.15;
// A hidden page's timers run about once a second: schedule further ahead then.
const HIDDEN_LOOKAHEAD_S = 1.5;
const TICK_MS = 25;
const CLICK_S = 0.03;
const WAKE_EVERY_MS = 1000;
// An audio clock that has not moved for this long is taken as stopped, whatever its state says.
const STALL_MS = 250;

type AudioContextClass = typeof AudioContext;

export interface Metronome {
  /** The beats so far, page clock, heard (or felt) times. */
  readonly beats: readonly number[];
  /** The next beat's page-clock time, for a view that pulses with it. */
  nextBeat(): number | null;
  /** Beats given a click, and beats that passed without one (no running audio). */
  readonly counts: { readonly sounded: number; readonly silent: number };
  stop(): void;
}

/** One shared context: a browser lets it play only after a press, and keeps it running from then on. */
let context: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext);
  if (!Ctor) return null;
  if (!context || context.state === 'closed') context = new Ctor();
  wake(context);
  return context;
}

/** Resume a suspended (or, on iOS, interrupted) context; it settles later, or not without a press. */
function wake(ctx: AudioContext) {
  if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
}

/** Wake the audio from a press: start the context and play a silent sample, which is what Safari unlocks on. */
export function unlockAudio() {
  const ctx = audio();
  if (ctx) silence(ctx);
}

/** A silent sample: starts the rendering of a context that has stopped it. */
function silence(ctx: AudioContext) {
  try {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    source.connect(ctx.destination);
    source.start();
  } catch { /* nothing to unlock */ }
}

const PRESSES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

/**
 * While a page with a metronome is open: any press on it wakes the audio,
 * and so does coming back to it. Returns the cleanup.
 */
export function keepAudioAwake(): () => void {
  if (typeof document === 'undefined') return () => {};
  const onPress = () => { unlockAudio(); pressPlayback(); };
  const onShow = () => { if (!document.hidden && context) wake(context); };
  for (const type of PRESSES) document.addEventListener(type, onPress, { capture: true, passive: true });
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('pageshow', onShow);
  window.addEventListener('focus', onShow);
  return () => {
    for (const type of PRESSES) document.removeEventListener(type, onPress, { capture: true });
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('pageshow', onShow);
    window.removeEventListener('focus', onShow);
  };
}

/** Page-clock ms for an audio-clock time, as it will be heard. */
function pageTime(ctx: AudioContext, audioTime: number): number {
  const stamp = ctx.getOutputTimestamp?.();
  if (stamp && stamp.contextTime !== undefined && stamp.performanceTime !== undefined && stamp.performanceTime > 0) {
    return stamp.performanceTime + (audioTime - stamp.contextTime) * 1000;
  }
  const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return performance.now() + (audioTime - ctx.currentTime + latency) * 1000;
}

/** The audio-clock time heard at a page-clock time (pageTime's inverse). */
function audioTimeAt(ctx: AudioContext, page: number): number {
  return ctx.currentTime + (page - pageTime(ctx, ctx.currentTime)) / 1000;
}

/** A click at `at`; its gain node, to cut it off if the metronome stops first. */
function click(ctx: AudioContext, at: number, accent: boolean): GainNode {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = accent ? 1760 : 1320;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.5, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + CLICK_S);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + CLICK_S + 0.01);
  return gain;
}

/**
 * Beats at `bpm` from now on: a click each (`sound`), a tap each in the iOS
 * app (`haptic`). Every fourth is a little higher, to count by.
 */
export function startMetronome({ bpm, sound, haptic }: { bpm: number; sound: boolean; haptic: boolean }): Metronome {
  const period = 60 / bpm;
  const periodMs = period * 1000;
  const beats: number[] = [];
  const counts = { sounded: 0, silent: 0 };
  const ctx = sound ? audio() : null;
  const tapping = haptic && isNativeApp();
  let n = 0;
  // The next beat's page-clock time, the grid every beat is on; the first a moment from now.
  let next = performance.now() + 100;
  // Beat `n` on the audio clock, while the context runs: later beats count from it, so they keep its time.
  let anchor: { n: number; at: number } | null = null;
  let lastWake = performance.now();
  // The audio clock as last seen moving: a beat is sounded only while it moves.
  let seen = ctx ? { audio: ctx.currentTime, page: performance.now() } : null;
  if (ctx) silence(ctx);
  let timer: ReturnType<typeof setInterval> | null = null;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const pending = new Set<GainNode>();

  const push = (page: number) => {
    if (tapping) {
      const id = setTimeout(() => {
        timeouts.delete(id);
        void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      }, Math.max(0, page - performance.now()));
      timeouts.add(id);
    }
    beats.push(page);
    n++;
    next = page + periodMs;
  };

  const schedule = () => {
    const now = performance.now();
    const ahead = typeof document !== 'undefined' && document.hidden ? HIDDEN_LOOKAHEAD_S : LOOKAHEAD_S;
    if (ctx && seen && ctx.currentTime !== seen.audio) seen = { audio: ctx.currentTime, page: now };
    const live = ctx && seen && ctx.state === 'running' && now - seen.page < STALL_MS ? ctx : null;
    if (ctx && !live) {
      anchor = null;
      if (now - lastWake >= WAKE_EVERY_MS) { lastWake = now; wake(ctx); silence(ctx); }
    }
    if (live && !anchor) {
      // The audio has just started (or come back): the clicks join the grid at the next beat.
      let at = audioTimeAt(live, next);
      while (at < live.currentTime + 0.01) { counts.silent++; push(next); at += period; }
      anchor = { n, at };
    }
    if (live && anchor) {
      for (;;) {
        const at = anchor.at + (n - anchor.n) * period;
        if (at > live.currentTime + ahead) break;
        // A beat already past (timers held back while hidden) keeps its place, but is not sounded late.
        if (at >= live.currentTime - 0.005) {
          const gain = click(live, at, n % 4 === 0);
          pending.add(gain);
          setTimeout(() => pending.delete(gain), (at - live.currentTime + CLICK_S) * 1000 + 100);
          counts.sounded++;
        } else {
          counts.silent++;
        }
        push(pageTime(live, at));
      }
      return;
    }
    // No running audio: the beats on the page's clock, seen (and felt) but not heard.
    while (next <= now + ahead * 1000) { counts.silent++; push(next); }
  };
  schedule();
  timer = setInterval(schedule, TICK_MS);
  return {
    beats,
    counts,
    nextBeat: () => {
      const now = performance.now();
      return beats.find((b) => b >= now) ?? null;
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
      timeouts.forEach(clearTimeout);
      timeouts.clear();
      // Clicks scheduled ahead are cut off, so a new tempo does not overlap the old one's.
      pending.forEach((gain) => gain.disconnect());
      pending.clear();
    },
  };
}
