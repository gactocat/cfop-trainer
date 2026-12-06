// A share image's payload with its times as the device shows them
// (shown-time.ts): the server draws what it is sent, at scale 1, so the
// image matches the screen. A solve's payload is made from the solve as
// shown (shown-solve.ts: its recognition already in Exec's terms), so every
// time in it is scaled as execution; a practice attempt's recognition is
// scaled as recognition. The inspection stays as measured, as on the
// screen. The link and the post's text follow solve/shown-link.ts.

import { shownMs, shownRecogMs, shownTps } from '@/lib/shown-time';
import { isPracticePayload, type AnySharePayload } from './payload';

const tps = (value: number | null) => (value === null ? null : Math.round(shownTps(value) * 100) / 100);

export function shownSharePayload(payload: AnySharePayload): AnySharePayload {
  if (isPracticePayload(payload)) {
    return {
      ...payload,
      ms: shownMs(payload.ms),
      recognitionMs: payload.recognitionMs === null ? null : shownRecogMs(payload.recognitionMs),
      tps: tps(payload.tps),
      sequence: payload.sequence.map((m) => ({ ...m, at: m.at === null ? null : shownMs(m.at) })),
    };
  }
  // A +2's two seconds are added on the server: the time shown is the whole scaled, as the screen's.
  const ms = payload.penalty === 'plus2' ? shownMs(payload.ms + 2000) - 2000 : shownMs(payload.ms);
  return {
    ...payload,
    ms: Math.max(0, ms),
    tps: tps(payload.tps),
    stages: payload.stages.map((s) => ({
      ...s, ms: shownMs(s.ms), recognitionMs: shownMs(s.recognitionMs), executionMs: shownMs(s.executionMs), tps: tps(s.tps),
    })),
  };
}
