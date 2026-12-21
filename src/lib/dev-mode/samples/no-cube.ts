// The sample of someone who has practised for about seven months without a
// smart cube (sample-data.ts): some 700 Full Solves timed by hand, from
// around 45 s down to around 22 s, on uneven days with two breaks, a few +2
// and DNF, and practice attempts by day. Every load gives the same solves:
// the numbers come from a fixed seed and the ids from their order. Only the
// dates move, counted back from `today`: the last session is always
// yesterday's, so none is ever in the future.

import type { SampleSet } from '@/lib/dev-mode/sample-data';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { SAMPLE_ID_PREFIX } from '@/lib/dev-mode/dev-mode-settings';
import { SAMPLE_SCRAMBLES } from './scrambles';
import { seeded } from './seeded';

const DAYS = 212;
/** Breaks, in days ago (both ends included). */
const BREAKS = [[148, 137], [71, 65]] as const;
/** The hours a session starts at: mostly evenings. */
const HOURS = [7, 12, 18, 19, 20, 20, 21, 21] as const;

export function noCubeSample(today: Date): SampleSet {
  const random = seeded(20261221);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const solves: SolveRecord[] = [];
  const practiceTimes: string[] = [];
  const at = (daysAgo: number, hour: number, seconds: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, 0, seconds).toISOString();

  for (let ago = DAYS; ago >= 1; ago--) {
    if (BREAKS.some(([from, to]) => ago <= from && ago >= to)) continue;
    const first = ago === DAYS;
    const last = ago <= 2;
    // Keener and less keen weeks.
    const keen = 0.52 + 0.2 * Math.sin(ago / 17);
    const hour = HOURS[Math.floor(random() * HOURS.length)];
    if (random() < keen || first || last) {
      const level = (20.5 + 24.5 * Math.exp(-2.6 * (1 - ago / DAYS))) * Math.exp(gauss() * 0.03);
      const count = 2 + Math.floor(random() * 10);
      let seconds = Math.floor(random() * 1800);
      for (let i = 0; i < count; i++) {
        // A long tail: now and then a solve goes wrong.
        const slip = random() < 0.05 ? 1.15 + random() * 0.25 : 1;
        const ms = Math.round(level * Math.exp(gauss() * 0.11) * slip * 1000);
        const fate = random();
        seconds += Math.round(ms / 1000 + 25 + random() * 50);
        solves.push({
          id: `${SAMPLE_ID_PREFIX}no-cube-${String(solves.length + 1).padStart(4, '0')}`,
          version: 1,
          event: 'cfop',
          recordedAt: at(ago, hour, seconds),
          scramble: SAMPLE_SCRAMBLES[solves.length % SAMPLE_SCRAMBLES.length],
          ms,
          timer: 'hand',
          ...(fate < 0.015 ? { penalty: 'dnf' as const } : fate < 0.05 ? { penalty: 'plus2' as const } : {}),
        });
      }
    }
    if (random() < keen * 0.75 || last) {
      const attempts = 5 + Math.floor(random() * 26);
      let seconds = Math.floor(random() * 1200);
      for (let i = 0; i < attempts; i++) {
        seconds += Math.round(6 + random() * 14);
        practiceTimes.push(at(ago, Math.max(hour - 1, 0), seconds));
      }
    }
  }
  return { solves: solves.reverse(), practiceTimes };
}
