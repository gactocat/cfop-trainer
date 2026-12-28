'use client';

// Study only (branch gactocat/recog-colour, never for main): Recog's look on
// every screen, switched in place: 今 (as on main) or A (no colour of its own),
// 1 to 4, how a solve's share is drawn beside "Recog 32%" (in A), and 印, the
// small squares that say which part of a case's bar is Recog. 見本 fills the screens on a preview, which has
// no accounts: made-up solves, recognition measured in practice, and a
// developer cube (キューブ) to turn on the screen. It steps aside while timing.
import { useState, useSyncExternalStore } from 'react';
import { useSmartCube } from '@/hooks/useSmartCube';
import { selectionHaptic } from '@/lib/haptics';
import { setMeasureRecognition } from '@/lib/practice-settings-store';
import { getRecogStudy, getRecogStudyServer, setRecogStudy, subscribeRecogStudy, type RecogWay, type ShareWay } from '@/lib/recog-study';
import { disconnect } from '@/lib/smart-cube-store';
import { connectTestCube } from '@/lib/test-cube-store';

const WAYS: readonly [RecogWay, string, string][] = [['now', '今', '今の main のまま'], ['a', 'A', '専用の色なし']];
const SHARES: readonly [ShareWay, string][] = [['1', '割合: 二つの濃さの輪'], ['2', '割合: 短い棒'], ['3', '割合: 数字だけ'], ['4', '割合: 今の輪']];

export function RecogStudySwitch() {
  const study = useSyncExternalStore(subscribeRecogStudy, getRecogStudy, getRecogStudyServer);
  const cube = useSmartCube();
  const [folded, setFolded] = useState(false);
  if (!study.shown) return null;
  const testCube = cube.virtual && cube.status === 'connected';
  const face = (on: boolean) => `press-none flex h-control min-w-7 items-center justify-center rounded-control px-1 text-note leading-none font-medium ${on ? 'bg-white text-body shadow-sm dark:bg-zinc-600' : ''}`;
  const toggle = (label: string, title: string, on: boolean, press: () => void) => (
    <button type="button" aria-pressed={on} title={title} onClick={() => { selectionHaptic(); press(); }} className={face(on)}>{label}</button>
  );
  return (
    <div data-ui="RecogStudySwitch" data-timer-hide lang="ja" translate="no"
      className="fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-2 z-[60] flex items-center gap-px rounded-surface border border-zinc-300 bg-zinc-200/90 p-0.5 text-secondary shadow-md select-none dark:border-zinc-700 dark:bg-zinc-800/90">
      {folded ? toggle('▸', '見本の切り替えを開く', false, () => setFolded(false)) : (
        <>
          <div role="radiogroup" aria-label="Recog" className="flex gap-px">
            {WAYS.map(([way, label, title]) => (
              <button key={way} type="button" role="radio" aria-checked={way === study.way} title={title} className={face(way === study.way)}
                onClick={() => { if (way !== study.way) { selectionHaptic(); setRecogStudy({ way }); } }}>{label}</button>
            ))}
          </div>
          <span aria-hidden className="mx-1 h-4 w-px bg-zinc-400/60" />
          <div role="radiogroup" aria-label="割合" className="flex gap-px">
            {SHARES.map(([share, title]) => {
              const on = study.way !== 'now' && share === study.share;
              return (
                <button key={share} type="button" role="radio" aria-checked={on} title={title} className={face(on)}
                  onClick={() => { if (!on) { selectionHaptic(); setRecogStudy({ share, way: 'a' }); } }}>{share}</button>
              );
            })}
          </div>
          <span aria-hidden className="mx-1 h-4 w-px bg-zinc-400/60" />
          {toggle('印', '棒の濃さの小さい四角を Recog と Exec の前に', study.mark && study.way !== 'now', () => setRecogStudy({ mark: !study.mark }))}
          <span aria-hidden className="mx-1 h-4 w-px bg-zinc-400/60" />
          {toggle('見本', '作り物の記録で画面を埋める', study.samples, () => {
            if (!study.samples) setMeasureRecognition(true);
            else if (testCube) disconnect();
            setRecogStudy({ samples: !study.samples });
          })}
          {study.samples && toggle('キューブ', '画面で回せる開発用キューブをつなぐ', testCube, () => { if (testCube) disconnect(); else void connectTestCube(); })}
          {toggle('◂', 'たたむ', false, () => setFolded(true))}
        </>
      )}
    </div>
  );
}
