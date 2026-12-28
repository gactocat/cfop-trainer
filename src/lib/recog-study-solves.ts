// Study only (lib/recog-study.ts): the cube solves a preview is filled with,
// made by scripts/evaluation-solves.mjs, nobody's, counted back from today.
import solves from '@/lib/recog-study-solves.json';
import type { SampleSet } from '@/lib/dev-mode/sample-data';
import type { SolveRecord } from '@/lib/solve/solve-record';

export const recogStudySample = (today: Date): SampleSet => ({
  solves: (solves as unknown as (SolveRecord & { hoursAgo: number })[]).map(({ hoursAgo, ...solve }) => ({ ...solve, recordedAt: new Date(today.getTime() - hoursAgo * 3_600_000).toISOString() })),
  practiceTimes: [],
});
