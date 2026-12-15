// A metronome for the F2L lookahead drill: a click each beat from Web Audio,
// scheduled a little ahead on the audio clock so it keeps time, and in the
// iOS app a light tap with it when asked (Haptics, timed by the page, so
// looser). Every beat is kept on the page's clock (performance.now()), as
// heard: the audio clock read through getOutputTimestamp, so the output's
// latency is in it. The drill scores the cube's moves against these.

import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { isNativeApp } from '@/lib/native';

const LOOKAHEAD_S = 0.15;
const TICK_MS = 25;
const CLICK_S = 0.03;

type AudioContextClass = typeof AudioContext;

export interface Metronome {
  /** The beats so far, page clock, heard (or felt) times. */
  readonly beats: readonly number[];
  /** The next beat's page-clock time, for a view that pulses with it. */
  nextBeat(): number | null;
  stop(): void;
}

/** One shared context: a browser lets it play only after a press, and keeps it running from then on. */
let context: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext);
  if (!Ctor) return null;
  context ??= new Ctor();
  if (context.state === 'suspended') void context.resume().catch(() => {});
  return context;
}

/** Wake the audio from a press (Safari plays only once a press has started it). */
export const unlockAudio = () => { audio(); };

/** Page-clock ms for an audio-clock time, as it will be heard. */
function pageTime(ctx: AudioContext, audioTime: number): number {
  const stamp = ctx.getOutputTimestamp?.();
  if (stamp && stamp.contextTime !== undefined && stamp.performanceTime !== undefined && stamp.performanceTime > 0) {
    return stamp.performanceTime + (audioTime - stamp.contextTime) * 1000;
  }
  const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return performance.now() + (audioTime - ctx.currentTime + latency) * 1000;
}

function click(ctx: AudioContext, at: number, accent: boolean) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = accent ? 1760 : 1320;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.5, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + CLICK_S);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + CLICK_S + 0.01);
}

/**
 * Beats at `bpm` from now on: a click each (`sound`), a tap each in the iOS
 * app (`haptic`). Every fourth is a little higher, to count by.
 */
export function startMetronome({ bpm, sound, haptic }: { bpm: number; sound: boolean; haptic: boolean }): Metronome {
  const period = 60 / bpm;
  const beats: number[] = [];
  // Without a running audio clock (no press yet on the page) the beats are silent, on the page's clock.
  const shared = sound ? audio() : null;
  const ctx = shared?.state === 'running' ? shared : null;
  const tapping = haptic && isNativeApp();
  let n = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  // The first beat a moment from now.
  const startAudio = ctx ? ctx.currentTime + 0.1 : 0;
  const startPage = performance.now() + 100;
  const schedule = () => {
    for (;;) {
      const audioAt = startAudio + n * period;
      if (ctx ? audioAt > ctx.currentTime + LOOKAHEAD_S : startPage + n * period * 1000 > performance.now() + LOOKAHEAD_S * 1000) break;
      const page = ctx ? pageTime(ctx, audioAt) : startPage + n * period * 1000;
      if (ctx) click(ctx, audioAt, n % 4 === 0);
      if (tapping) {
        const id = setTimeout(() => {
          timeouts.delete(id);
          void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
        }, Math.max(0, page - performance.now()));
        timeouts.add(id);
      }
      beats.push(page);
      n++;
    }
  };
  schedule();
  timer = setInterval(schedule, TICK_MS);
  return {
    beats,
    nextBeat: () => {
      const now = performance.now();
      return beats.find((b) => b >= now) ?? null;
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
      timeouts.forEach(clearTimeout);
      timeouts.clear();
    },
  };
}
