'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { useAlgorithms } from '@/hooks/useAlgorithms';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useF2LRandomSelection } from '@/hooks/useF2LRandomSelection';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { evenParts, handTime } from '@/lib/hold-timer';
import { useMounted } from '@/hooks/useMounted';
import { useKeepAwake } from '@/hooks/useNativeTimer';
import { useOLLAlgorithms } from '@/hooks/useOLLAlgorithms';
import { useOLLRandomSelection } from '@/hooks/useOLLRandomSelection';
import { usePllRandomSelection } from '@/hooks/usePllRandomSelection';
import { usePracticeHolding } from '@/hooks/usePracticeSettings';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { useOfferTestCubeMoves } from '@/hooks/useTestCube';
import {
  goOnTrack, planRep, readReps, REP_COUNTS, type RepCount, startTrack, trackDone, trackQuarter, type RepReading, type RepTrack,
} from '@/lib/drills/alg-reps';
import {
  addRepAttempt, getServerSnapshot, getSnapshot, newId, setDrillSettings, subscribe, type RepAttempt, type RepPick, type RepSet, type RepWay,
} from '@/lib/drills/drill-store';
import { median } from '@/lib/drills/pll-two-side';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { pressesSettle } from '@/lib/stop-press';
import { formatTps } from '@/lib/shown-time';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { guideView } from '@/lib/smart-cube/setup-guide';
import { subscribeTurns } from '@/lib/smart-cube-store';
import { timerFaceOf } from '@/lib/solve/solve-screen';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import type { TimeRecord } from '@/types/pll';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { Figure, Figures } from '../Figure';
import { ScrambleMoves, TimerHead } from '../SolveScreens';
import { CubeConnection } from '../SolveToolbar';
import { StripPortal, useSideStrip } from '../SideStrip';
import { buttonClass, CARD, DONE_TEXT, ERROR_TEXT, GUIDE, Icon, KeyHint, NextIcon, Panel, primaryIconButtonClass, Segmented, Select, NOTICE_TEXT } from '../ui';
import { DrillBars, Swatch } from './DrillBars';
import { DrillResultGuide, DrillUseGuide, USE_GUIDES } from './DrillGuide';
import { DrillRing, drillLapMs, DrillSampleSwitch } from './DrillSample';
import { useDevOnly } from './F2LLookaheadDrill';

// The algorithm repeat drill (developer mode only for now, docs/drills.md):
// one algorithm (the one starred for a case picked from a list's
// selection: at random, the slowest in practice, or chosen) turned 3, 5 or
// 10 times in a row, to take out the stops in it and even out its speed.
// On a smart cube no setup is needed: the turns are followed through the
// algorithm (lib/drills/alg-reps.ts), each repetition timed, the stops in
// it found and placed before their move; a wrong turn marks that
// repetition, to go on from the next or start over. Without one, the hold
// timer times them all and the time is shared out. Ten attempts make a
// session. Kept on this device only.

/** Attempts in a session. */
export const REP_SESSION = 10;

const SETS: readonly RepSet[] = ['pll', 'oll', 'f2l'];
const IDS: Record<RepSet, readonly string[]> = { pll: PLL_IDS, oll: OLL_IDS, f2l: F2L_IDS };
const PRESETS: Record<RepSet, Record<string, readonly string[]>> = { pll: PRESET_ALGORITHMS, oll: OLL_PRESET_ALGORITHMS, f2l: F2L_PRESET_ALGORITHMS };
/** A case's name as its list writes it: T, OLL 21, F2L 5. */
const caseName = (id: string) => id.replace('-', ' ');

interface Target { set: RepSet; caseId: string; algorithm: string }

interface Result {
  attempt: RepAttempt;
  reading: RepReading | null;
  labels: string[];
}

export function AlgRepeatDrill() {
  const active = useDevOnly();
  if (!active) return null;
  return <Suspense fallback={null}><NamedCase /><RepeatScreens /></Suspense>;
}

/** A case named in the address (the Drills list's advice, `?set=oll&case=OLL-21`): chosen, as the case picker would. */
function NamedCase() {
  const params = useSearchParams();
  const set = params.get('set');
  const caseId = params.get('case');
  useEffect(() => {
    if (!set || !caseId || !SETS.includes(set as RepSet) || !IDS[set as RepSet].includes(caseId)) return;
    setDrillSettings({ repSet: set as RepSet, repPick: 'case', repCase: caseId });
  }, [set, caseId]);
  return null;
}

/** The lists' starred algorithms and selections, as one shape. */
function useLists() {
  const pll = useAlgorithms();
  const oll = useOLLAlgorithms();
  const f2l = useF2LAlgorithms();
  const pllSel = usePllRandomSelection().selected;
  const ollSel = useOLLRandomSelection().selected;
  const f2lSel = useF2LRandomSelection().selected;
  return useMemo(() => {
    const starred: Record<RepSet, (id: string) => { algorithm: string; times: TimeRecord[] } | null> = {
      pll: (id) => pll.starredFor(id as never),
      oll: (id) => oll.starredFor(id as never),
      f2l: (id) => f2l.starredFor(id as never),
    };
    const selected: Record<RepSet, readonly string[]> = {
      pll: PLL_IDS.filter((id) => pllSel.has(id)),
      oll: OLL_IDS.filter((id) => ollSel.has(id)),
      f2l: F2L_IDS.filter((id) => f2lSel.has(id)),
    };
    return { starred, selected };
  }, [pll, oll, f2l, pllSel, ollSel, f2lSel]);
}

type Lists = ReturnType<typeof useLists>;

/** The median of a starred algorithm's last five times, seconds; null without times. */
const recentTime = (times: readonly TimeRecord[] | undefined) => median((times ?? []).slice(-5).map((r) => r.seconds));

/** The algorithm to repeat: of the list's selection (all its cases without one), as `pick` says. */
function pickTarget(set: RepSet, pick: RepPick, chosen: string | null, lists: Lists, seed: number): Target {
  const ids = lists.selected[set].length ? lists.selected[set] : IDS[set];
  let caseId: string;
  if (pick === 'case' && chosen && IDS[set].includes(chosen)) caseId = chosen;
  else if (pick === 'slow') {
    const timed = ids.map((id) => ({ id, time: recentTime(lists.starred[set](id)?.times) })).filter((c) => c.time !== null);
    caseId = timed.length ? timed.reduce((a, b) => (b.time! > a.time! ? b : a)).id : ids[Math.floor(seed * ids.length)];
  } else caseId = ids[Math.min(ids.length - 1, Math.floor(seed * ids.length))];
  // A preset written with its AUF ("(U2) M2 U ..."): the algorithm without it, as a starred one is kept.
  const algorithm = lists.starred[set](caseId)?.algorithm || splitAuf(PRESETS[set][caseId][0]).rest;
  return { set, caseId, algorithm };
}

function RepeatScreens() {
  const { t } = useT();
  const mounted = useMounted();
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { repSet: set, repPick: pick, repCase, repCount: reps, repWay: way } = data.settings;
  const lists = useLists();
  const [seed, setSeed] = useState(() => Math.random());
  const target = useMemo(() => pickTarget(set, pick, repCase, lists, seed), [set, pick, repCase, lists, seed]);
  const cube = useSmartCube();
  const connected = mounted && cube.status === 'connected';
  const cubeClock = cube.link?.capabilities.cubeClock ?? true;
  const frame = holdingFrame(usePracticeHolding(set));
  const labels = useMemo(() => planRep(target.algorithm, frame)?.steps.map((s) => s.moves) ?? [], [target.algorithm, frame]);
  const strip = useSideStrip();

  // A session is of one way and one count: changing either starts a new one.
  const [sessionOf, setSessionOf] = useState(() => ({ id: newId(), way, reps }));
  if (sessionOf.way !== way || sessionOf.reps !== reps) setSessionOf({ id: newId(), way, reps });
  const sessionAttempts = data.reps.filter((a) => a.session === sessionOf.id);
  const sessionDone = sessionAttempts.length >= REP_SESSION;
  const [result, setResult] = useState<Result | null>(null);
  const resultAt = useRef(0);

  const save = useCallback((attempt: Omit<RepAttempt, 'id' | 'session' | 'at' | 'way' | 'set' | 'caseId' | 'algorithm' | 'reps'>, reading: RepReading | null) => {
    const full: RepAttempt = {
      id: newId(), session: sessionOf.id, at: new Date().toISOString(), way, set: target.set, caseId: target.caseId, algorithm: target.algorithm, reps, ...attempt,
    };
    addRepAttempt(full);
    resultAt.current = performance.now();
    setResult({ attempt: full, reading, labels });
  }, [sessionOf.id, way, target, reps, labels]);

  // --- The smart cube: the turns followed through the algorithm, from the first.
  const trackKey = `${target.algorithm}|${frame.U}${frame.F}|${reps}|${way}`;
  const [tracked, setTracked] = useState<{ key: string; track: RepTrack | null }>({ key: '', track: null });
  if (tracked.key !== trackKey) setTracked({ key: trackKey, track: startTrack(target.algorithm, frame, reps) });
  const track = tracked.key === trackKey ? tracked.track : null;
  const latest = useRef({ track, save, cubeClock, moves: labels.length, key: trackKey });
  useEffect(() => { latest.current = { track, save, cubeClock, moves: labels.length, key: trackKey }; });
  const byCube = way === 'cube' && connected && result === null && track !== null;
  useEffect(() => {
    if (!byCube) return;
    return subscribeTurns((turn) => {
      const now = latest.current;
      if (!now.track || trackDone(now.track)) return;
      const next = trackQuarter(now.track, { face: turn.face, amount: turn.amount, cubeTime: turn.cubeTime });
      if (next === now.track) return;
      latest.current = { ...now, track: next };
      setTracked({ key: now.key, track: next });
      if (!trackDone(next)) return;
      const reading = readReps(next.done, now.moves, now.cubeClock);
      now.save({
        ms: Math.round(reading.totalMs), repMs: reading.reps.map((r) => (r.ms === null ? null : Math.round(r.ms))), stops: reading.stopCount,
        longestStopMs: reading.longest ? Math.round(reading.longest.ms) : null, longestBefore: reading.longest?.before ?? null,
        tps: reading.tps, broken: reading.broken,
      }, reading);
    });
  }, [byCube]);
  const setTrack = (next: RepTrack | null) => {
    latest.current = { ...latest.current, track: next };
    setTracked({ key: trackKey, track: next });
  };
  useOfferTestCubeMoves(!byCube ? [] : [{ kind: 'solution', alg: target.algorithm, grip: frame }]);
  useKeepAwake(way === 'cube' && connected);

  // --- Without a cube: the hold timer, all the repetitions in one time.
  const [timing, setTiming] = useState<number | null>(null);
  const sample = useTimerSample();
  const byTimer = mounted && way === 'timer' && result === null;
  const stopTimer = (at: number) => {
    if (timing === null) return;
    const ms = handTime(timing, at, performance.now());
    setTiming(null);
    if (sample !== 'today') pressesSettle(at);
    save({ ms, repMs: evenParts(ms, reps) }, null);
  };
  const hold = useHoldTimer({
    active: byTimer,
    state: timing !== null ? 'running' : 'idle',
    pressOnNext: false,
    onStart: setTiming,
    onStop: stopTimer,
    onAbort: () => setTiming(null),
    onNext: () => {},
  });
  const goNext = useCallback(() => {
    if (sessionDone) setSessionOf({ id: newId(), way, reps });
    setResult(null);
    setSeed(Math.random());
    setTracked({ key: '', track: null });
  }, [sessionDone, way, reps]);
  // The Space that stopped the timer brings the result; only a later one goes on.
  useSpacebar((pressedAt) => { if (pressedAt - resultAt.current > 400) goNext(); }, result !== null);

  if (!mounted) return null;

  if (result) {
    const nextLabel = t(sessionDone ? 'drills.newSession' : 'trainer.noScramble.next');
    return (
      <div data-ui="RepeatDrill.result" className="mx-auto w-full max-w-3xl space-y-area">
        {result.reading ? (
          <DrillResultGuide summary={'drillGuide.reps.result.cube'} rows={[
            ['Spread', 'drillGuide.reps.spread'], ['Stops', 'drillGuide.reps.stops'], ['Longest', 'drillGuide.reps.longest'], ['TPS', 'drillGuide.tps'],
          ]} />
        ) : (
          <DrillResultGuide summary={'drillGuide.reps.result.timer'} rows={[['Time', 'drillGuide.reps.time'], ['Reps', 'drillGuide.reps.reps']]} />
        )}
        {strip && (
          <StripPortal primary>
            <button type="button" onClick={goNext} aria-label={nextLabel} title={nextLabel} className={primaryIconButtonClass()}><NextIcon /></button>
          </StripPortal>
        )}
        <section className={`${CARD} flex flex-col items-center gap-area p-surface`}>
          <p className="text-center text-read">
            <span translate="no" className="font-mono font-semibold text-body">{caseName(result.attempt.caseId)}</span>
            <span className="mx-item text-faint">·</span>
            <code translate="no" className="font-mono text-body">{result.attempt.algorithm}</code>
            <span className="ml-item font-mono text-faint">×{result.attempt.reps}</span>
          </p>
          <ResultFigures result={result} />
          {result.reading && <RepRows reading={result.reading} labels={result.labels} />}
          {result.reading && <StopsByMove reading={result.reading} labels={result.labels} />}
          {result.reading && <Verdict reading={result.reading} labels={result.labels} />}
          {!strip && (
            <button type="button" onClick={goNext} className={buttonClass('primary')}>
              {nextLabel}
              <KeyHint>Space</KeyHint>
            </button>
          )}
        </section>
        <Panel title={t(sessionDone ? 'drills.sessionDone' : 'drills.session')} icon={<Icon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Icon>}
          aside={<span className="font-mono text-note tabular-nums text-faint">{Math.min(sessionAttempts.length, REP_SESSION)} / {REP_SESSION}</span>}>
          <div className={`${CARD} space-y-area p-surface`}>
            <SessionTrend attempts={sessionAttempts} />
          </div>
        </Panel>
      </div>
    );
  }

  const busy = timing !== null || (track !== null && (track.done.length > 0 || track.progress.step > 0 || track.current !== null));
  const pickValue = pick === 'case' && repCase && IDS[set].includes(repCase) ? repCase : pick === 'case' ? 'random' : pick;
  const controls = (
    <div data-ui="RepeatDrill.controls" className="flex w-full flex-wrap items-center justify-center gap-item">
      <Segmented label={t('drills.reps.set')} value={set} mono onChange={(value: RepSet) => { setDrillSettings({ repSet: value, ...(pick === 'case' ? { repPick: 'random' } : {}) }); setSeed(Math.random()); }}
        options={SETS.map((value) => ({ value, label: value.toUpperCase(), disabled: busy }))} />
      <Select label={t('drills.reps.pick')} value={pickValue} className="w-36"
        onChange={(value: string) => {
          if (value === 'random' || value === 'slow') setDrillSettings({ repPick: value });
          else setDrillSettings({ repPick: 'case', repCase: value });
          setSeed(Math.random());
        }}
        disabled={busy}
        options={[
          { value: 'random', label: t('drills.reps.random') },
          { value: 'slow', label: t('drills.reps.slow') },
          ...(lists.selected[set].length ? lists.selected[set] : IDS[set]).map((id) => ({ value: id, label: caseName(id) })),
        ]} />
      <Segmented label={t('drills.reps.count')} value={String(reps)} mono onChange={(value) => setDrillSettings({ repCount: Number(value) as RepCount })}
        options={REP_COUNTS.map((n) => ({ value: String(n), label: `×${n}`, disabled: busy }))} />
      <Segmented label={t('drills.twoSide.way')} value={way} onChange={(value: RepWay) => setDrillSettings({ repWay: value })}
        options={[{ value: 'timer', label: t('drills.reps.timer'), disabled: busy }, { value: 'cube', label: t('drills.twoSide.cube'), disabled: busy }]} />
    </div>
  );

  const view = track ? guideView(track.plan, track.progress) : null;
  return (
    <div className="mx-auto w-full max-w-xl space-y-area">
      <DrillSampleSwitch />
      <DrillUseGuide guide={way === 'cube' ? USE_GUIDES.repsCube : USE_GUIDES.repsTimer} params={{ count: reps }} hidden={busy} />
      <section data-ui="RepeatDrill" className={`${CARD} mx-auto flex w-full max-w-xl flex-col items-center gap-area p-surface`}>
        {controls}
        <div data-ui="RepeatDrill.algorithm" className="flex w-full flex-col items-center gap-pair">
          <span className="flex items-center gap-item text-read">
            <span translate="no" className="font-mono font-semibold text-body">{caseName(target.caseId)}</span>
            <span translate="no" className="font-mono text-faint">×{reps}</span>
          </span>
          <ScrambleMoves tokens={track?.plan.tokens ?? target.algorithm.split(' ')} done={way === 'cube' && connected && view ? view.doneTokens : null} />
        </div>
        {way === 'cube' ? (
          !connected ? (
            <div className="flex flex-col items-center gap-item">
              <p className={`text-center ${GUIDE}`}>{t('drills.connect')}</p>
              <CubeConnection />
            </div>
          ) : track ? (
            <CubeProgress track={track} onGoOn={() => setTrack(goOnTrack(track))} onRestart={() => setTrack(startTrack(target.algorithm, frame, reps))} />
          ) : <p className={`text-read ${ERROR_TEXT}`}>{t('drills.reps.unreadable')}</p>
        ) : sample !== 'today' ? (
          <div data-ui="RepeatDrill.timer" onContextMenu={hold.pressProps.onContextMenu} className="tc-ring flex w-full flex-col items-center gap-item select-none">
            <DrillRing by="hand" label={t('trainer.hold.aria')} ready timingSince={timing} hold={hold.phase} onPress={timing === null ? hold.pressProps.onPointerDown : undefined}
              lapMs={drillLapMs(data.reps.filter((a) => a.reps === reps && a.set === set).map((a) => a.ms))} />
            <p className={`h-5 text-center ${GUIDE}`}>{timing !== null && t('drills.reps.stop')}</p>
          </div>
        ) : (
          <div data-ui="RepeatDrill.timer" onPointerDown={hold.pressProps.onPointerDown} onContextMenu={hold.pressProps.onContextMenu}
            className="flex w-full cursor-pointer touch-none flex-col items-center gap-pair select-none">
            <TimerHead face={timerFaceOf({ inspectionSince: null, hold: hold.phase, timingSince: timing })} inspectionSince={null} inspectionSeconds={15} />
            {/* How to start is the guide band's; the line keeps its place for how to stop. */}
            <p className={`h-5 text-center ${GUIDE}`}>{timing !== null && t('drills.reps.stop')}</p>
          </div>
        )}
      </section>
    </div>
  );
}

/** The repetitions as dots (done, with a mistake, under way) and what to do now: start, go on, or after a mistake go on or start over. */
function CubeProgress({ track, onGoOn, onRestart }: { track: RepTrack; onGoOn: () => void; onRestart: () => void }) {
  const { t } = useT();
  const started = track.done.length > 0 || track.progress.step > 0 || track.current !== null;
  return (
    <div data-ui="RepeatDrill.progress" className="flex w-full flex-col items-center gap-part">
      <div className="flex items-center gap-item" aria-label={`${track.done.length} / ${track.reps}`}>
        {Array.from({ length: track.reps }, (_, i) => {
          const rep = track.done[i];
          const now = i === track.done.length;
          return (
            <span key={i} className={`size-3 rounded-full ${rep ? (rep.broken ? 'bg-rose-500 dark:bg-rose-400' : 'bg-emerald-600 dark:bg-emerald-400')
              : now && track.broken ? 'bg-rose-500 dark:bg-rose-400' : now && started ? 'bg-emerald-600/40 dark:bg-emerald-400/40' : 'bg-zinc-200 dark:bg-zinc-700'}`} />
          );
        })}
      </div>
      <div className="flex min-h-10 flex-col items-center justify-center gap-item text-center text-read">
        {track.broken ? (
          <>
            <p className={ERROR_TEXT}>{t('drills.reps.mistake', { n: track.done.length + 1 })}</p>
            <div className="flex gap-item">
              <button data-ui="RepeatDrill.goOn" type="button" onClick={onGoOn} className={buttonClass('primary')}>{t('drills.reps.goOn')}</button>
              <button data-ui="RepeatDrill.restart" type="button" onClick={onRestart} className={buttonClass('secondary')}>{t('drills.restart')}</button>
            </div>
          </>
        ) : (
          // What to do before the first turn is the guide band's.
          started && <p className={GUIDE}>{t('drills.reps.going')}</p>
        )}
      </div>
    </div>
  );
}

function ResultFigures({ result }: { result: Result }) {
  const { attempt, reading } = result;
  if (!reading) {
    return (
      <Figures fill className="w-full max-w-xl">
        <Figure label="Time" value={formatSolveTime(attempt.ms)} />
        <Figure label="Per rep" value={formatSolveTime(attempt.ms / attempt.reps)} />
        <Figure label="Reps" value={attempt.reps} />
      </Figures>
    );
  }
  return (
    <Figures fill className="w-full max-w-xl">
      <Figure label="Per rep" value={formatSolveTime(reading.meanMs)} />
      <Figure label="Spread" value={formatSolveTime(reading.spreadMs)} />
      <Figure label="Stops" value={reading.stopCount} />
      <Figure label="Longest" value={formatSolveTime(reading.longest?.ms ?? null)} />
      <Figure label="TPS" value={reading.tps === null ? '-' : formatTps(reading.tps)} />
    </Figures>
  );
}

/**
 * Each repetition on a row of its own, from its first move: a dot a move
 * at its start, the stops shaded and named by the move they came before,
 * so a stop before the same move each time lines up as a column of names.
 */
function RepRows({ reading, labels }: { reading: RepReading; labels: readonly string[] }) {
  const { t } = useT();
  const spans = reading.reps.map((r) => (r.steps.length ? r.steps[r.steps.length - 1].end - r.steps[0].start : 0));
  const lead = Math.max(0, ...reading.reps.flatMap((r) => r.stops.filter((s) => s.before === 0).map((s) => s.ms)));
  const from = -lead;
  const to = Math.max(500, ...spans);
  const pad = (to - from) * 0.02;
  const x = (ms: number) => ((ms - from + pad) / (to - from + 2 * pad)) * 100;
  const step = [0.5, 1, 2, 5].find((s) => (to - from) / 1000 / s <= 8) ?? 10;
  const ticks = Array.from({ length: Math.floor(to / 1000 / step) + 1 }, (_, i) => i * step);
  return (
    <figure data-ui="RepeatDrill.rows" className="w-full">
      <div className="flex flex-col gap-pair">
        {reading.reps.map((rep, r) => {
          const origin = rep.steps[0]?.start ?? 0;
          return (
            <div key={r} data-ui="RepeatDrill.row" className={`flex items-center gap-item ${rep.broken ? 'opacity-60' : ''}`}>
              <span className="w-5 shrink-0 text-right font-mono text-note tabular-nums text-faint">{r + 1}</span>
              <div className="relative h-8 min-w-0 flex-1" aria-hidden>
                {rep.stops.map((stop) => (
                  <span key={stop.before} className="absolute inset-y-0.5 flex items-start justify-center rounded-mark bg-rose-500/15 dark:bg-rose-400/20"
                    style={{ left: `${x(stop.at)}%`, width: `${Math.max(1, x(stop.at + stop.ms) - x(stop.at))}%` }}>
                    <span translate="no" className={`truncate font-mono text-note font-semibold ${ERROR_TEXT}`}>{labels[stop.before]}</span>
                  </span>
                ))}
                <span className="absolute top-[60%] right-0 left-0 h-px bg-zinc-300 dark:bg-zinc-700" />
                {rep.steps.map((s, i) => (
                  <span key={i} className={`absolute top-[60%] size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${rep.broken ? 'bg-zinc-400 dark:bg-zinc-500' : 'bg-emerald-600 dark:bg-emerald-400'}`}
                    style={{ left: `${x(s.start - origin)}%` }} />
                ))}
              </div>
              <span className="w-12 shrink-0 text-right font-mono text-note tabular-nums text-body">
                {rep.broken ? '×' : formatSolveTime(rep.ms)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-item">
        <span className="w-5 shrink-0" />
        <div className="relative h-4 min-w-0 flex-1 font-mono text-note tabular-nums text-faint" aria-hidden>
          {ticks.map((sec) => (
            <span key={sec} className="absolute -translate-x-1/2" style={{ left: `${x(sec * 1000)}%` }}>{`${sec}s`}</span>
          ))}
        </div>
        <span className="w-12 shrink-0" />
      </div>
      <figcaption className="mt-pair flex flex-wrap justify-center gap-x-area gap-y-pair text-note text-faint">
        <span className="inline-flex items-center gap-pair"><span className="size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />{t('drills.reps.legend.move')}</span>
        <Swatch className="bg-rose-500/15 dark:bg-rose-400/20">{t('drills.reps.legend.stop')}</Swatch>
        {reading.broken > 0 && <span className="inline-flex items-center gap-pair"><span className="font-mono">×</span>{t('drills.reps.legend.broken')}</span>}
      </figcaption>
    </figure>
  );
}

/** The algorithm's moves in a row, each with the repetitions that stopped before it under it: a regrip shows as the same move every time. */
function StopsByMove({ reading, labels }: { reading: RepReading; labels: readonly string[] }) {
  const { t } = useT();
  const clean = reading.reps.filter((r) => !r.broken).length;
  return (
    <figure data-ui="RepeatDrill.byMove" className="w-full">
      <figcaption className="mb-item text-center text-note font-medium text-body">{t('drills.reps.byMove', { count: clean })}</figcaption>
      <div className="flex flex-wrap justify-center gap-pair">
        {labels.map((label, i) => {
          const n = reading.stopsBefore[i] ?? 0;
          return (
            <span key={i} className="flex min-w-8 flex-col items-center rounded-control border border-zinc-200 px-pair py-pair dark:border-zinc-700">
              <span translate="no" className="font-mono text-note font-semibold text-body">{label}</span>
              <span className={`font-mono text-note tabular-nums ${n === 0 ? 'text-zinc-400 dark:text-zinc-500'
                : n >= Math.max(2, clean / 2) ? `font-semibold ${ERROR_TEXT}` : NOTICE_TEXT}`}>
                {n}
              </span>
            </span>
          );
        })}
      </div>
    </figure>
  );
}

function Verdict({ reading, labels }: { reading: RepReading; labels: readonly string[] }) {
  const { t } = useT();
  const where = reading.longest;
  const text = !where ? t('drills.reps.noStops')
    : t('drills.reps.longest', { n: where.before + 1, move: labels[where.before] ?? '', time: formatSolveTime(where.ms) });
  return <p data-ui="RepeatDrill.verdict" className={`text-center text-read font-medium ${where ? 'text-secondary' : DONE_TEXT}`}>{text}</p>;
}

/** The session's attempts: the time a repetition and, on a cube, the stops. */
function SessionTrend({ attempts }: { attempts: readonly RepAttempt[] }) {
  const { t } = useT();
  const perRep = (a: RepAttempt) => {
    const done = a.repMs.filter((ms): ms is number => ms !== null);
    return done.length ? done.reduce((x, y) => x + y, 0) / done.length : null;
  };
  const cube = attempts[0]?.way === 'cube';
  return (
    <>
      <DrillBars title={t('drills.reps.trend.time')} total={REP_SESSION}
        good={t(cube ? 'drills.reps.trend.clean' : 'drills.reps.trend.faster')} bad={t(cube ? 'drills.reps.trend.stopped' : 'drills.reps.trend.slower')}
        bars={attempts.map((a, i) => {
          const ms = perRep(a);
          const before = i > 0 ? perRep(attempts[i - 1]) : null;
          return {
            value: ms === null ? null : ms / 1000,
            good: cube ? (a.stops ?? 0) === 0 && (a.broken ?? 0) === 0 : before === null || (ms ?? Infinity) <= before,
            text: formatSolveTime(ms),
          };
        })} />
      {cube && (
        <DrillBars title={t('drills.trend.stops')} total={REP_SESSION} max={3}
          good={t('drills.trend.clean')} bad={t('drills.trend.stopped')}
          bars={attempts.map((a) => ({ value: a.stops ?? 0, good: (a.stops ?? 0) === 0, text: String(a.stops ?? 0) }))} />
      )}
    </>
  );
}

