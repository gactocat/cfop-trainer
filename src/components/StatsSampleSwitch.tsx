'use client';

import { useEffect, useRef } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import { useSolves } from '@/hooks/useSolves';
import { useStatsMerged } from '@/hooks/useStatsMerged';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { demoAllowed, demoAsked, fillDemo } from '@/lib/stats-demo';
import { setStatsSample, STATS_SAMPLES, type StatsSampleId } from '@/lib/stats-sample';

// SAMPLE, this branch only. In English and Japanese, as nothing of it stays.
const WORDS = {
  en: { name: 'Sample', merged: 'Joined', today: "Today's", fill: 'Fill with 75 made-up solves' },
  ja: { name: '見本', merged: 'まとめた形', today: 'いまの形', fill: '見本のソルブを 75 件入れる' },
};
const DASHED = 'relative inline-flex h-control items-center justify-center rounded-control border border-dashed border-zinc-400 px-item text-note font-medium whitespace-nowrap text-body dark:border-zinc-500';

const useWords = () => WORDS[useT().locale === 'ja' ? 'ja' : 'en'];

/** The branch's switch in the header of Stats and of Full Solve's records: joined, or as they are today. It also does what ?demo= asks. */
export function StatsSampleSwitch() {
  const merged = useStatsMerged();
  const words = useWords();
  const { mode } = usePersistence();
  const { status } = useSolves('cfop');
  const filled = useRef(false);
  useEffect(() => {
    // Once the app has opened its database.
    const count = demoAsked();
    if (count === null || filled.current || mode !== 'guest' || status === 'loading') return;
    filled.current = true;
    void fillDemo(count);
  }, [mode, status]);
  return (
    <span data-ui="StatsSampleSwitch" className={DASHED}>
      {words.name}
      <select aria-label={words.name} value={merged ? 'merged' : 'today'} className="absolute -inset-y-1.5 inset-x-0 w-full cursor-pointer text-lead opacity-0"
        onChange={({ target }) => setStatsSample(target.value as StatsSampleId)}>
        {STATS_SAMPLES.map((id) => <option key={id} value={id}>{words[id]}</option>)}
      </select>
    </span>
  );
}

/** Where there is no solve to look at: puts the made-up ones into this browser. */
export function StatsDemoButton() {
  const words = useWords();
  const mounted = useMounted();
  const { mode } = usePersistence();
  if (!mounted || mode !== 'guest' || !demoAllowed()) return null;
  return <button type="button" data-ui="StatsDemoButton" className={DASHED} onClick={() => void fillDemo(75)}>{words.fill}</button>;
}
