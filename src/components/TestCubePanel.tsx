'use client';

import { useEffect, useRef, useState } from 'react';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useTestCube, useTestCubeHints, useTestCubePace } from '@/hooks/useTestCube';
import { useT } from '@/hooks/useT';
import { useDemoCube } from '@/lib/demo-cube';
import type { MessageKey } from '@/i18n/messages';
import { CUBE_COLOURS } from '@/lib/smart-cube/holding';
import { TEST_CUBE_KEYS, moveForKey } from '@/lib/smart-cube/test-cube';
import type { TestCubeHintKind } from '@/lib/test-cube-hints';
import { disconnect } from '@/lib/smart-cube-store';
import {
  connectTestCube, faultTestCube, resetGrip, runTestCube, runTestCubeHint, solveTestCubeWithCfop, stopRun, turnTestCube, type CfopCross,
} from '@/lib/test-cube-store';
import { applyPacePreset, PACE_PRESETS, presetOf, RECOG_RANGE_MS, setHumanLevel, setStagePace, setTestCubeMethod, TEST_CUBE_METHODS, TPS_RANGE, type PacePreset, type TestCubeMethod } from '@/lib/test-cube-pace-store';
import { HUMAN_LEVELS, PACE_STAGES, type HumanLevel, type PaceStage } from '@/lib/solver/cfop-solver';
import { InfoTip } from './InfoTip';
import { MarkSolvedButton } from './MarkSolvedButton';
import { buttonClass, INPUT, NOTICE_TEXT, Segmented } from './ui';

const FACE_MOVES = ['U', "U'", 'D', "D'", 'R', "R'", 'L', "L'", 'F', "F'", 'B', "B'"];
const OTHER_MOVES = ['M', "M'", 'x', "x'", 'y', "y'", 'z', "z'"];
const GAPS = [100, 250, 500, 1000];
const PACE_LABEL: Record<PaceStage, MessageKey> = {
  cross: 'smartCube.test.pace.cross',
  f2l: 'smartCube.test.pace.f2l',
  oll: 'smartCube.test.pace.oll',
  pll: 'smartCube.test.pace.pll',
};
/** With Roux, the stage that takes each pace. */
const ROUX_PACE_LABEL: Record<PaceStage, MessageKey> = { cross: 'solve.stage.fb', f2l: 'solve.stage.sb', oll: 'solve.stage.cmll', pll: 'solve.stage.lse' };
const HINT_LABEL: Record<TestCubeHintKind, MessageKey> = {
  setup: 'smartCube.test.hint.setup',
  solution: 'smartCube.test.hint.solution',
  scramble: 'smartCube.test.hint.scramble',
  unscramble: 'smartCube.test.hint.unscramble',
};

const typing = (target: EventTarget | null) => {
  const el = target as (HTMLElement & { isContentEditable?: boolean }) | null;
  return el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || !!el?.isContentEditable;
};

// The developer cube's controls (the test cube in the code), over every
// screen while it is connected: buttons and keys that turn it, a box to run
// moves one by one, the moves the screen offers (the setup, the solution,
// the scramble) in one tap, a CFOP solve from where the cube is (its cross
// colour, each stage's TPS and recognition and how human-like it is set
// beside it, kept on this device), and "mark as solved". It folds down to a small tab.
export function TestCubePanel() {
  const { t } = useT();
  const cube = useSmartCube();
  const on = !useDemoCube() && cube.virtual && cube.status === 'connected';
  const { run, rotated, solving, unsolvable } = useTestCube();
  const hints = useTestCubeHints();
  const [open, setOpen] = useState(true);
  const [alg, setAlg] = useState('');
  const [gap, setGap] = useState(250);
  const [invalid, setInvalid] = useState(false);
  const [cfopCross, setCfopCross] = useState<CfopCross>('auto');
  const pace = useTestCubePace();
  const preset = presetOf(pace);
  const paceLabel = pace.method === 'roux' ? ROUX_PACE_LABEL : PACE_LABEL;
  const box = useRef<HTMLElement | null>(null);

  // Pages and the practice screen leave this much room at the bottom, so the
  // panel covers none of their buttons.
  useEffect(() => {
    const root = document.documentElement;
    const element = box.current;
    if (!on || !element) return;
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--test-cube-inset', `${Math.ceil(element.getBoundingClientRect().height) + 20}px`);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--test-cube-inset');
    };
  }, [on, open]);

  // Checks made without a developer account (scripts, agents) connect it from
  // the console: window.__devCube.connect(), turn it with turn('R U'), and
  // make its link misbehave with fault('silence'). Nothing on screen offers it.
  useEffect(() => {
    (window as Window & { __devCube?: unknown }).__devCube = { connect: connectTestCube, disconnect, turn: turnTestCube, fault: faultTestCube };
  }, []);

  // Keys turn the cube anywhere, except while typing or with a modifier held.
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      const move = moveForKey(event.key);
      if (!move) return;
      event.preventDefault();
      turnTestCube(move);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on]);

  if (!on) return null;

  const play = (moves: string) => setInvalid(!runTestCube(moves, gap));
  const button = 'h-control rounded-control border border-zinc-300 bg-white px-pair font-mono text-read font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800';
  const small = buttonClass('secondary');
  const select = 'h-control rounded-control border border-zinc-300 bg-white px-pair text-lead dark:border-zinc-700 dark:bg-zinc-950';
  const offered = buttonClass('primary');

  if (!open) {
    return (
      <button ref={(element) => { box.current = element; }} type="button" onClick={() => setOpen(true)} aria-label={t('smartCube.test.show')}
        className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 z-[55] inline-flex items-center gap-pair rounded-full border border-amber-400 bg-amber-50 px-part py-pair text-read font-semibold text-amber-900 shadow-lg dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100">
        <span aria-hidden className="size-2 rounded-full bg-amber-500" />
        {t('smartCube.test.title')}
        <span aria-hidden>▴</span>
      </button>
    );
  }

  // No backdrop blur: it would make the panel the containing block of the
  // (i)'s fixed bubble, which the panel's scrolling would then cut off.
  return (
    <section data-ui="TestCubePanel" ref={(element) => { box.current = element; }} aria-label={t('smartCube.test.title')}
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 z-[55] max-h-[70vh] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-surface border border-amber-400 bg-amber-50/95 p-surface text-read text-body shadow-xl dark:border-amber-600 dark:bg-zinc-900/95">
      <div className="mb-item flex items-center justify-between gap-item">
        <h2 className="flex items-center gap-pair text-read font-semibold text-amber-900 dark:text-amber-200">
          <span aria-hidden className="size-2 rounded-full bg-amber-500" />
          {t('smartCube.test.title')}
        </h2>
        <button type="button" onClick={() => setOpen(false)} aria-label={t('smartCube.test.hide')}
          className="rounded-mark px-item text-faint hover:bg-amber-100 hover:text-body dark:hover:bg-zinc-800">▾</button>
      </div>

      <div className="grid grid-cols-7 gap-pair sm:grid-cols-10">
        {[...FACE_MOVES, ...OTHER_MOVES].map((move) => (
          <button key={move} type="button" className={button} onClick={() => turnTestCube(move)}>{move}</button>
        ))}
      </div>
      <div className="mt-item flex flex-wrap items-center gap-x-part gap-y-pair text-note">
        <button type="button" className={small} disabled={!rotated} onClick={resetGrip}>{t('smartCube.test.resetGrip')}</button>
        <MarkSolvedButton variant="link" />
      </div>

      <div className="mt-part flex flex-wrap gap-item">
        {hints.map((hint) => (
          <button key={hint.kind} type="button" title={hint.alg} disabled={run !== null || solving} onClick={() => setInvalid(!runTestCubeHint(hint, gap))}
            className={offered}>
            {t(HINT_LABEL[hint.kind])}
          </button>
        ))}
        {/* The message floats over the panel, so the controls stay where they are. */}
        <span className="relative inline-flex">
          <button type="button" disabled={run !== null || solving} aria-busy={solving} className={offered}
            onClick={() => void solveTestCubeWithCfop(cfopCross, pace)}>
            {t(pace.method === 'roux' ? 'smartCube.test.rouxSolve' : 'smartCube.test.cfop')}
          </button>
          <InfoTip help="dev.testCubeCfop" className="ml-pair" />
          {unsolvable && (
            <span role="status" className="absolute bottom-full left-0 z-10 mb-pair whitespace-nowrap rounded-control border border-amber-400 bg-amber-100 px-item py-pair text-note font-medium text-amber-900 shadow dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100">
              {t('smartCube.test.cfop.unsolvable')}
            </span>
          )}
        </span>
      </div>
      <div className="mt-item flex flex-wrap items-center gap-x-part gap-y-pair text-note">
        <label className="flex items-center gap-pair">
          {t(pace.method === 'roux' ? 'smartCube.test.rouxBottom' : 'smartCube.test.cfop.cross')}
          <select value={cfopCross} onChange={(event) => setCfopCross(event.target.value as CfopCross)} className={select}>
            <option value="auto">{t('smartCube.test.cfop.auto')}</option>
            {CUBE_COLOURS.map((colour) => <option key={colour} value={colour}>{t(`solve.colour.${colour}`)}</option>)}
          </select>
        </label>
      </div>
      <div data-ui="TestCubePanel.pace" role="group" aria-label={t('smartCube.test.pace')}
        className="mt-item grid grid-cols-[auto_repeat(4,minmax(0,1fr))] items-center gap-x-pair gap-y-pair text-note">
        <span />
        {PACE_STAGES.map((stage) => <span key={stage} className="text-center font-medium text-body">{t(paceLabel[stage])}</span>)}
        <span className="font-medium text-body">{t('smartCube.test.pace.tps')}</span>
        {PACE_STAGES.map((stage) => (
          <PaceField key={stage} label={`${t(paceLabel[stage])} ${t('smartCube.test.pace.tps')}`} value={pace[stage].tps}
            min={TPS_RANGE.min} max={TPS_RANGE.max} onCommit={(tps) => setStagePace(stage, { tps })} />
        ))}
        <span className="font-medium text-body">{t('smartCube.test.pace.recog')}</span>
        {PACE_STAGES.map((stage) => (
          <PaceField key={stage} label={`${t(paceLabel[stage])} ${t('smartCube.test.pace.recog')}`} value={pace[stage].recogMs / 1000}
            min={RECOG_RANGE_MS.min / 1000} max={RECOG_RANGE_MS.max / 1000} onCommit={(seconds) => setStagePace(stage, { recogMs: Math.round(seconds * 1000) })} />
        ))}
      </div>
      <Segmented<PacePreset> label={t('smartCube.test.pace.preset')} value={preset} onChange={applyPacePreset} className="mt-item"
        options={(Object.keys(PACE_PRESETS) as PacePreset[]).map((name) => ({ value: name, label: t(`smartCube.test.pace.${name}`) }))} />
      <div data-ui="TestCubePanel.method" className="mt-item flex flex-wrap items-center gap-x-item gap-y-pair text-note">
        <span className="font-medium text-body">{t('smartCube.test.method')}</span>
        <Segmented<TestCubeMethod> label={t('smartCube.test.method')} value={pace.method} onChange={setTestCubeMethod}
          options={TEST_CUBE_METHODS.map((method) => ({ value: method, label: t(`smartCube.test.method.${method}`) }))} />
      </div>
      <div data-ui="TestCubePanel.human" className="mt-item flex flex-wrap items-center gap-x-item gap-y-pair text-note">
        <span className="font-medium text-body">{t('smartCube.test.human')}</span>
        <Segmented<HumanLevel> label={t('smartCube.test.human')} value={pace.human} onChange={setHumanLevel}
          options={HUMAN_LEVELS.map((level) => ({ value: level, label: t(`smartCube.test.human.${level}`) }))} />
      </div>

      {run && (
        <div className="mt-item flex items-center gap-item text-note">
          <span className="tabular-nums text-secondary">{t('smartCube.test.running', { done: run.done, total: run.total })}</span>
          <button type="button" className={small} onClick={stopRun}>{t('smartCube.test.stop')}</button>
        </div>
      )}

      <details className="mt-item text-note">
      <summary className="cursor-pointer text-body">{t('smartCube.test.alg')}</summary>
      <form className="mt-item space-y-item" onSubmit={(event) => { event.preventDefault(); play(alg); }}>
        <label className="sr-only" htmlFor="test-cube-alg">{t('smartCube.test.alg')}</label>
        <textarea id="test-cube-alg" rows={2} value={alg} spellCheck={false} autoCapitalize="none"
          onChange={(event) => { setAlg(event.target.value); setInvalid(false); }}
          placeholder="R U R' U'"
          className="w-full rounded-control border border-zinc-300 bg-white px-item py-pair font-mono text-lead dark:border-zinc-700 dark:bg-zinc-950" />
        <div className="flex flex-wrap items-center gap-item text-note">
          <label className="flex items-center gap-pair">
            {t('smartCube.test.gap')}
            <select value={gap} onChange={(event) => setGap(Number(event.target.value))}
              className="rounded-control border border-zinc-300 bg-white px-pair py-pair text-lead dark:border-zinc-700 dark:bg-zinc-950">
              {GAPS.map((ms) => <option key={ms} value={ms}>{t('smartCube.test.ms', { ms })}</option>)}
            </select>
          </label>
          <button type="submit" className={small} disabled={!alg.trim() || run !== null}>{t('smartCube.test.run')}</button>
        </div>
      </form>
      </details>
      {invalid && <p role="alert" className={`mt-pair text-read ${NOTICE_TEXT}`}>{t('smartCube.test.invalid')}</p>}

      <details className="mt-item text-note">
        <summary className="cursor-pointer text-body">{t('smartCube.test.keys')}</summary>
        <p className="mt-pair text-secondary">{t('smartCube.test.keysHelp')}</p>
        <dl className="mt-pair grid grid-cols-4 gap-x-part gap-y-pair font-mono">
          {Object.entries(TEST_CUBE_KEYS).map(([key, move]) => (
            <div key={key} className="flex justify-between gap-pair">
              <dt className="uppercase text-faint">{key}</dt>
              <dd>{move}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

/**
 * A number the pace is set to, typed freely and kept when the field is left
 * or Enter is pressed (out of range, it is brought into it; unreadable, it
 * goes back). A preset's new value replaces what is shown.
 */
function PaceField({ label, value, min, max, onCommit }: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.'));
    if (draft.trim() !== '' && Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n * 100) / 100)));
    setDraft(null);
  };
  return (
    <input type="text" inputMode="decimal" aria-label={label} title={label} value={draft ?? String(value)}
      onChange={(event) => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }}
      className={`${INPUT} w-full min-w-0 text-center tabular-nums`} />
  );
}
