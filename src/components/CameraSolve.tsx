'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from '@/hooks/useAppNavigation';
import { useCameraGuide, type SeenCube } from '@/hooks/useCameraGuide';
import { useDevMode } from '@/hooks/useDevMode';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { useHoldTimer } from '@/hooks/useHoldTimer';
import { useKeepAwake, useNativeTimer } from '@/hooks/useNativeTimer';
import { useScramble } from '@/hooks/useScramble';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useSpacebar } from '@/hooks/useSpacebar';
import { useWarmCube } from '@/hooks/useWarmCube';
import { CameraError, type CameraFacing, type CameraProblem, type CameraSource, type CameraWay } from '@/lib/camera/camera-source';
import { lies, standardView, viewsOf, widestView, type CameraChoice, type CameraWidth, type PhoneCamera } from '@/lib/camera/camera-view';
import { getCameraSettings, getServerCameraSettings, setCameraSettings, subscribeCameraSettings } from '@/lib/camera/camera-settings-store';
import { keepSolve } from '@/lib/camera/kept-solves';
import { CameraFrames, openNativeCamera, type CameraNews, type KeptSolves } from '@/lib/camera/native-camera';
import { openPageCamera } from '@/lib/camera/page-camera';
import { isNativeApp, NativeBridge } from '@/lib/native';
import { SITE } from '@/lib/share-image/payload';
import { useT } from '@/hooks/useT';
import type { NextMove } from '@/lib/smart-cube/guide-cube';
import type { ColourHolding, Frame } from '@/lib/smart-cube/holding';
import { scrambleState } from '@/lib/solve/scramble';
import { DEFAULT_INSPECTION_SECONDS, inspectionPenalty, type InspectionSeconds } from '@/lib/solve/inspection';
import { saveSolve } from '@/lib/solve-store';
import { solveLink } from '@/lib/solve/solve-link';
import { handSolve, type SolveRecord } from '@/lib/solve/solve-record';
import { solveScreenOf, timerFaceOf } from '@/lib/solve/solve-screen';
import { filmedRecord } from '@/lib/solve/video-solve';
import { setTimerFocus } from '@/lib/timer-focus';
import { openLiveThread, type LiveResult, type LiveRun, type LiveStage, type LiveThread, type LiveView } from '@/lib/video-reader/live-client';
import type { LiveTrouble } from '@/lib/video-reader/live-reader';
import type { ReadProblem } from '@/lib/video-reader/read-error';
import { CameraMeasures, degreesText, noteRun, type CameraRunRow } from './CameraMeasures';
import { KeptSolveRead, KeptSolveRows } from './KeptSolves';
import { ReadVerdict } from './ReadVerdict';
import { RecordLead } from './SolveRecords';
import { PenaltyButtons } from './SolvePenalty';
import { SolveScale } from './SolveScale';
import { cubeSolveStatus, ScrambleHead, SolveFrame, SolveResult, TimerHead } from './SolveScreens';
import { VirtualCube } from './VirtualCube';
import { buttonClass, Loader, Segmented, Select, SettingRow, SettingsGroup, Switch } from './ui';

// A solve in front of the phone's camera, without a smart cube
// (docs/camera-solve.md): the scramble, guided by a small picture; started and
// stopped by hand as Full Solve is without a smart cube (ModeSolve): a press
// held and let go, after the inspection when that is on, and a press to stop.
// Then the turns are read from every frame, and shown as any solve's result
// with the hand's time. In developer mode only, in the iOS app only and in
// Japanese only. Nothing from the camera is sent anywhere, nor kept unless
// its owner asks for it.

/** On a large window, the room at the top and at the foot, as a solve's (ModeSolve). */
const ROOM = 'large:[--solve-room:11.25rem] large:[--solve-tail:2.25rem]';
/**
 * How tall the camera's picture is, at the foot beside the button: as much
 * as a window can spare next to its cube. With the cube beside the rest
 * (`side`), what the scramble leaves of its column. The foot is a line's
 * height (3rem, 2.25rem on a large window) and the rest of the picture's,
 * with a little under it where there is no card round it (`stack`).
 */
const PICTURE = '[--picture:clamp(4.5rem,22dvh-4.75rem,7rem)] side:[--picture:clamp(3rem,40dvh-6.75rem,7rem)] [--foot-more:calc(var(--picture)-3rem)] stack:[--foot-more:calc(var(--picture)-1.5rem)]';

const NO_CAMERA: Record<CameraProblem, string> = {
  denied: 'カメラを使えません。設定アプリで許可してください。',
  none: 'カメラが見つかりません。',
  failed: 'カメラを始められませんでした。',
};
// A line break is where it reads best on a phone.
const UNREAD: Record<ReadProblem | 'fault', string> = {
  'not-solved': '止めたとき、キューブはそろっていませんでした。',
  'no-cube': 'キューブが映っているコマが足りず、\n手順は読めませんでした。',
  'no-turns': '回した手は見つかりませんでした。',
  'too-short': '短すぎて、手順は読めませんでした。',
  fault: '途中で問題が起き、手順は読めませんでした。',
};
const OTHER_SCRAMBLE = '画面のスクランブルからは\nつながりませんでした。\n映っていた並びから読んでいます。';

/** By the reader's colours. */
const COLOUR = ['白', '赤', '緑', '黄', 'オレンジ', '青'];
/** What keeps the cube from being read, and what helps. */
const TROUBLE: Record<Exclude<LiveTrouble, object>, string> = {
  absent: 'キューブが映っていません。',
  dark: '暗くて読めません。明るくしてください。',
  small: 'キューブが小さくて読めません。近づけてください。',
  'one-side': '角をカメラに向けて、\n2 面以上見せてください。',
  unsolved: '1 手ずつ案内するには、\n先にそろったキューブを見せてください。',
};
const troubleText = (trouble: LiveTrouble) => (typeof trouble === 'string' ? TROUBLE[trouble]
  : `${COLOUR[trouble.colour]}が${COLOUR[trouble.as]}に見えています。\n光の当たり方を変えてください。`);

/** What the simulator's launch arguments, or on a computer the address, ask of the screen. */
interface Test { simulator: boolean; scramble: string | null }

interface Over {
  result: LiveResult;
  /** With its turns, or when they could not be read, with the time alone. */
  record: SolveRecord;
  /** Read, but not from the scramble shown. */
  otherScramble: boolean;
  row: CameraRunRow;
  /** When it was solved, and how the cube was held for its scramble. */
  solvedAt: string;
  scrambleHolding: ColourHolding;
}

export function CameraSolve() {
  const router = useRouter();
  const { known, active } = useDevMode();
  const [test, setTest] = useState<Test | null>(null);
  // The page is only in a build made with the networks, which is never put
  // online: on a computer it is open, for the checks (scripts/verify-camera-solve.mts).
  const allowed = isNativeApp() ? active || !!test?.simulator : test !== null;

  useEffect(() => {
    let here = true;
    const found: Promise<Test> = isNativeApp()
      ? CameraFrames.test().then(({ simulator, scramble }) => ({ simulator, scramble: scramble ?? null }))
      : Promise.resolve({ simulator: false, scramble: new URLSearchParams(window.location.search).get('scramble') });
    void found.then((args) => { if (here) setTest(args); });
    return () => { here = false; };
  }, []);
  useEffect(() => {
    if (isNativeApp() && known && !active && test && !test.simulator) router.replace('/');
  }, [known, active, test, router]);

  return allowed && test ? <SolveScale value><Solves given={test.scramble} /></SolveScale> : null;
}

/** Whether the app is in front; behind, the camera is let go of. */
const inFront = () => document.visibilityState !== 'hidden';
const subscribeInFront = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};

/** The screen stands upright; an iPhone Duo's inner one lies when the phone is held upright. */
const isUpright = () => window.innerHeight >= window.innerWidth;
const subscribeUpright = (listener: () => void) => {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
};

/**
 * The kept solve being read again. Outside the component, as an account that
 * finishes loading makes the whole page anew (AccountBoundary), and a press
 * just before that must not be lost.
 */
let readingAgain: string | null = null;

function Solves({ given }: { given: string | null }) {
  const settings = useSyncExternalStore(subscribeCameraSettings, getCameraSettings, getServerCameraSettings);
  const { top, front, frame, inspection, inspectionSeconds } = useSolveSettings('cfop');
  const feed = useScramble();
  const scramble = given ?? feed.scramble;
  const [over, setOver] = useState<Over | null>(null);
  /** A solve kept on the phone, being read again; the camera is off meanwhile. */
  const [again, setAgain] = useState(() => readingAgain);
  const readAgain = useCallback((name: string | null) => {
    readingAgain = name;
    setAgain(name);
  }, []);
  useEffect(() => () => {
    // Left for another page, it is not begun again on the way back. The address changes a little after the page does.
    setTimeout(() => { if (!window.location.pathname.includes('/camera-solve')) readingAgain = null; }, 500);
  }, []);

  // One thread for all the solves, so the networks are loaded once.
  const [thread, setThread] = useState<LiveThread | null>(null);
  useEffect(() => {
    const opened = openLiveThread();
    let here = true;
    queueMicrotask(() => { if (here) setThread(opened); });
    return () => {
      here = false;
      opened.close();
    };
  }, []);

  const finish = useCallback(async (result: LiveResult, solved: string, attempt: Attempt) => {
    const now = new Date();
    const { read } = result;
    // On the scramble shown when its turns solve that, else on the one read.
    const shown = read && filmedRecord({ ...read, scramble: solved, scrambleHolding: { top, front } }, now);
    const made = read && (shown?.solved ? shown : filmedRecord({ ...read, scrambleHolding: { top: 'white', front: 'green' } }, now));
    const timed = handSolve(solved, result.ms, attempt, now);
    // Counted nowhere, read or not (`videoFit`).
    const record: SolveRecord = { ...timed, ...(made && { ...made.record, ms: timed.ms }), videoFit: made ? read.fit : 0, readFrom: 'camera' };
    const device = isNativeApp() ? await CameraFrames.device().catch(() => null) : null;
    const row = noteRun({
      ms: result.ms, read: !!made, asShown: read ? !!shown?.solved : null, fit: read?.fit ?? null, mirrored: result.mirrored,
      battery: device?.battery ?? null, thermal: device?.thermal ?? null, search: read?.ms.search ?? null, searches: read?.searches ?? 0, measures: result.measures,
    });
    void NativeBridge.debugLog({ message: `camera-solve ${JSON.stringify({ ...row, problem: result.problem, notation: read?.notation })}` }).catch(() => {});
    setOver({ result, record, otherScramble: !!made && !shown?.solved, row, solvedAt: now.toISOString(), scrambleHolding: { top, front } });
  }, [top, front]);

  const next = () => {
    setOver(null);
    if (!given) feed.next();
  };
  if (again) return <KeptSolveRead key={again} name={again} thread={thread} onBack={() => readAgain(null)} />;
  if (over) return <Result key={over.row.number} over={over} scramble={scramble} onNext={next} onAgain={() => setOver(null)} />;
  return (
    <Solve scramble={scramble} failed={feed.failed} frame={frame} thread={thread} settings={settings} inspectionSeconds={inspection ? inspectionSeconds : null}
      onNewScramble={given ? undefined : feed.next} onOver={finish} onReadAgain={readAgain} />
  );
}

const WAITING: LiveView = { phase: 'waiting', seen: false, mirrored: null, trouble: null, still: false };

/** What came of the inspection before a start, as on a solve's record. */
type Attempt = Pick<SolveRecord, 'penalty' | 'inspectionMs'>;

/** From the scramble to the solve read; the frame and the picture stay as they are throughout. */
function Solve({ scramble, failed, frame, thread, settings, inspectionSeconds, onNewScramble, onOver, onReadAgain }: {
  scramble: string | null;
  failed: boolean;
  frame: Frame;
  thread: LiveThread | null;
  settings: ReturnType<typeof getCameraSettings>;
  /** Null with the inspection off. */
  inspectionSeconds: InspectionSeconds | null;
  onNewScramble?: () => void;
  onOver: (result: LiveResult, scramble: string, attempt: Attempt) => Promise<void>;
  onReadAgain: (name: string) => void;
}) {
  const visible = useSyncExternalStore(subscribeInFront, inFront, () => true);
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState<CameraSource | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [view, setView] = useState<LiveView>(WAITING);
  const [settling, setSettling] = useState<{ stage: LiveStage; part: number } | null>(null);
  /** When the inspection began, and the solve being timed: as ModeSolve's, by the hand. */
  const [inspecting, setInspecting] = useState<number | null>(null);
  const [timer, setTimer] = useState<{ since: number; ms: number | null } & Attempt | null>(null);
  const attempt = useRef<Attempt>({});
  /** Counts the starts, so a solve left can begin again. */
  const [start, setStart] = useState(0);
  const run = useRef<LiveRun | null>(null);
  useWarmCube();
  const { screen, cube, see, forget } = useCameraGuide(scramble, frame, useCallback((states) => run.current?.expect(states), []));
  /** The scramble to be read now: another one does not open the camera again. */
  const asked = useRef(scramble);
  useEffect(() => {
    if (!scramble || asked.current === scramble) return;
    asked.current = scramble;
    run.current?.aim(scrambleState(scramble, frame));
  }, [scramble, frame]);
  const latest = useRef({ see, forget });
  useEffect(() => { latest.current = { see, forget }; });
  /** The cameras there are and the one in use, kept while another view is opened. */
  const [news, setNews] = useState<CameraNews>({});
  const upright = useSyncExternalStore(subscribeUpright, isUpright, () => true);
  const { facing, way, view: width, keepFrames } = settings;
  const going = useRef(false);
  useEffect(() => { going.current = timer !== null; });
  const note = useCallback(() => {
    if (!run.current) return;
    if (going.current) source?.note?.('solve', run.current.solving());
    else source?.note?.('guide', run.current.scrambling());
  }, [source]);
  const native = isNativeApp();
  const scrambled = scramble !== null;

  useEffect(() => {
    if (!thread || !scrambled || !visible) return;
    let here = true;
    let camera: CameraSource | null = null;
    const begin = async () => {
      try {
        const opened = await (native && way === 'native' ? openNativeCamera(facing, width, isUpright(), (more) => { if (here) setNews((was) => ({ ...was, ...more })); }) : openPageCamera(facing));
        if (!here) {
          opened.close();
          return;
        }
        camera = opened;
        setSource(opened);
        await thread.ready;
        if (!here) return;
        setLoaded(true);
        const live = thread.run({
          source: opened, scrambled: scrambleState(asked.current!, frame), holdAll: native && keepFrames,
          onView: (now) => { if (here) setView(now); },
          onCube: (now, phase) => { if (here) latest.current.see(now, phase); },
          onSettling: (stage, part) => { if (here) setSettling({ stage, part }); },
        });
        run.current = live;
        latest.current.forget();
        const result = await live.done;
        if (result) {
          opened.note?.('guide', live.scrambling());
          void noteSolve(opened, live.solving());
          run.current = null;
        }
        if (result && here) await onOver(result, asked.current!, attempt.current);
        else result?.frames?.keeper.close();
      } catch (error) {
        console.warn('The camera solve could not go on', error);
        if (native) void NativeBridge.debugLog({ message: `camera-solve could not go on: ${error instanceof Error ? `${error.name} ${error.message}` : String(error)}` }).catch(() => {});
        if (here) setProblem(error instanceof CameraError ? NO_CAMERA[error.problem] : '読み取りを続けられませんでした。');
      }
    };
    void begin();
    return () => {
      here = false;
      if (run.current) {
        camera?.note?.('guide', run.current.scrambling());
        if (going.current) camera?.note?.('solve', { left: true, ...run.current.solving() });
      }
      run.current?.leave();
      run.current = null;
      camera?.close();
      setSource(null);
      setProblem(null);
      setView(WAITING);
      setInspecting(null);
      setTimer(null);
      setSettling(null);
    };
  }, [thread, scrambled, visible, frame, facing, way, width, keepFrames, native, start, onOver]);

  // A foldable opened or closed looks at its user with another camera: from the start, with that one.
  useEffect(() => {
    if (!native || way !== 'native') return;
    const listening = CameraFrames.addListener('moved', () => setStart((n) => n + 1));
    return () => { void listening.then((handle) => handle.remove()).catch(() => {}); };
  }, [native, way]);
  // Turned on its side, the screen wants another view, but not in the middle of a solve.
  const stands = useRef(upright);
  useEffect(() => {
    if (stands.current === upright) return;
    stands.current = upright;
    if (native && way === 'native' && !going.current) queueMicrotask(() => setStart((n) => n + 1));
  }, [native, way, upright]);

  useEffect(() => {
    if (!source || view.phase === 'stopped') return;
    note();
    const timer = setInterval(note, NOTE_EVERY);
    return () => clearInterval(timer);
  }, [source, view.phase, note]);
  // The screen stays on while the camera is.
  useKeepAwake(!!source);

  // As Full Solve without a smart cube (ModeSolve): a tap starts the
  // inspection when it is on; then a press held, let go, and one to stop. What
  // the camera sees starts and stops nothing, and need not be the scramble.
  const readable = !!source && loaded && scramble !== null && !problem;
  const stopped = timer !== null && timer.ms !== null;
  const tapToInspect = readable && inspectionSeconds !== null && inspecting === null && timer === null;
  const startInspection = useCallback(() => setInspecting(performance.now()), []);
  const begin = () => {
    const since = performance.now(), inspectionMs = inspecting === null || inspectionSeconds === null ? null : since - inspecting;
    const penalty = inspectionMs === null ? null : inspectionPenalty(inspectionMs, inspectionSeconds!);
    attempt.current = { ...(inspectionMs !== null && { inspectionMs }), ...(penalty && { penalty }) };
    run.current?.begin(since);
    setInspecting(null);
    setTimer({ since, ms: null });
  };
  const stop = () => {
    if (!timer) return;
    const now = performance.now();
    run.current?.stop(now);
    setTimer({ ...timer, ms: now - timer.since });
  };
  const again = useCallback(() => setStart((n) => n + 1), []);
  const cancelInspection = useCallback(() => setInspecting(null), []);
  const hold = useHoldTimer({
    active: readable && !tapToInspect && !stopped,
    state: timer ? 'running' : 'idle',
    pressOnNext: false,
    onStart: begin,
    onStop: stop,
    onAbort: again,
    onNext: () => {},
  });
  useSpacebar(startInspection, tapToInspect);
  useEscapeKey(cancelInspection, inspecting !== null && hold.phase === 'idle' && timer === null);
  useNativeTimer((timer !== null && !stopped) || inspecting !== null, useCallback(() => (going.current ? again() : cancelInspection()), [again, cancelInspection]));
  const timing = solveScreenOf({ result: false, timing: timer !== null, inspectionSince: inspecting, hold: hold.phase, cubeReady: false }) === 'timer';
  // After the hold timer's own effect, so this one has the last word.
  useEffect(() => { setTimerFocus(timing); }, [timing, hold.phase]);
  useEffect(() => () => setTimerFocus(false), []);

  const { t } = useT();
  const ready = view.phase === 'ready';
  const status = problem ? <span className="text-amber-800 dark:text-amber-200">{problem}</span>
    : !source || !loaded ? 'カメラを準備しています'
      : ready ? <span className="font-medium text-emerald-700 dark:text-emerald-300">スクランブルを確かめました。</span>
        : guided(view, screen, cube, t);
  const press = !readable || timer ? undefined
    : tapToInspect ? (event: { preventDefault: () => void }) => { event.preventDefault(); startInspection(); } : hold.pressProps.onPointerDown;
  const shown = !ready && screen?.phase === 'scramble' ? screen : null;
  const rerouted = shown?.routeKind === 'reroute';
  const tokens = rerouted ? shown!.tokens : scramble?.split(' ') ?? [];
  const done = ready || screen?.phase === 'ready' ? tokens.length : shown?.routeKind ? shown.doneTokens : null;
  const wrong = shown?.undo ? `undo ${shown.undo}` : rerouted ? `another way: ${tokens.join(' ')}` : '';
  useEffect(() => { if (wrong) run.current?.say(wrong); }, [wrong]);
  // The next move turns on the cube only while the cube is known.
  const move: NextMove = shown && !timing && cube.sure ? shown.nextMove : { frame, alg: '' };
  return (
    <>
      <SolveFrame
        label={!timing ? 'スクランブル' : t(timer ? 'trainer.tapToStopAria' : inspecting !== null ? 'solve.inspection.aria' : 'trainer.hold.aria')}
        className={`${ROOM} ${PICTURE}`}
        cubeSize="large"
        deepFoot
        onPress={press}
        pressNear
        cube={<SeenCubeView cube={cube} sure={cube.sure && !view.still} move={move} />}
        head={timing ? (
          <TimerHead face={timerFaceOf({ inspectionSince: inspecting, hold: hold.phase, timingSince: timer?.since ?? null })} inspectionSince={inspecting} inspectionSeconds={inspectionSeconds ?? DEFAULT_INSPECTION_SECONDS}
            shown={stopped ? () => timer.ms! : undefined} note={stopped ? <Settling at={settling} /> : view.still && STANDS} />
        ) : (
          <ScrambleHead scramble={scramble} failed={failed} tokens={tokens} done={done} undo={shown?.undo ?? ''} rerouted={rerouted} lines={3} title="スクランブル" status={status}
            action={onNewScramble && (
              <button type="button" onClick={onNewScramble} disabled={!scramble} className={buttonClass('secondary', 'sm')}>別のスクランブル</button>
            )} />
        )}
        tail={(
          <div data-ui="CameraSolve.foot" className="flex h-[var(--picture)] items-center gap-3">
            <CameraPicture source={source} ready={ready} busy={!source || stopped} hidden={!!problem} />
            {problem && <button type="button" onClick={again} className={`${buttonClass('secondary', 'sm')} w-40`}>もう一度試す</button>}
          </div>
        )}
      />
      <div data-timer-hide="" className="mx-auto mt-4 w-full max-w-3xl space-y-4">
        <Settings settings={settings} native={native} news={news} upright={upright} onReadAgain={onReadAgain} />
        <CameraMeasures />
      </div>
    </>
  );
}

const STANDS = 'カメラの映像が止まっています。';

/** What came of the clock, with how hot the phone is, for its report. */
async function noteSolve(camera: CameraSource, solve: object) {
  if (!camera.note) return;
  const device = await CameraFrames.device().catch(() => null);
  camera.note('solve', { ...solve, ...device });
}

type Translate = ReturnType<typeof useT>['t'];
/** The line under the scramble while it is made: nothing while the turns go as shown, as a smart cube's. */
function guided(view: LiveView, screen: ReturnType<typeof useCameraGuide>['screen'], cube: SeenCube, t: Translate): ReactNode {
  const following = cube.phase === 'following' && cube.sure;
  if (view.still) return STANDS;
  if (view.trouble && !(following && (view.trouble === 'one-side' || view.trouble === 'small'))) return <span className="whitespace-pre-line">{troubleText(view.trouble)}</span>;
  if (cube.phase === 'lost') return <span className="whitespace-pre-line">{'見失いました。面を見せるか、\nこのまま手順どおりに回してください。'}</span>;
  if (cube.phase === 'unsolved') return view.seen ? 'キューブを見ています' : 'キューブを探しています';
  if (cube.stuck) return 'ほかの面も見せてください。';
  if (screen?.phase === 'ready') return 'スクランブルを確かめています';
  const status = cubeSolveStatus(screen, true);
  return status === 'solve.cube.routing' ? <Loader label={t(status)} /> : null;
}

/** The cube as read, held as the scramble has it; dimmed while that is not certain. */
function SeenCubeView({ cube: { state }, sure, move }: { cube: SeenCube; sure: boolean; move: NextMove }) {
  const guide = useMemo(() => ({ state, move }), [state, move]);
  return (
    <div data-ui="CameraSolve.cube" data-sure={sure || undefined}
      className={`h-full w-full transition-opacity duration-300 ${sure ? '' : 'opacity-35'}`}>
      <VirtualCube practice={null} holding={null} guide={guide} still className="h-full w-full" />
    </div>
  );
}

/** The phone's own report of how the scramble was followed is written this often (ms). */
const NOTE_EVERY = 5000;

/** What is still to be done after the stop. */
function Settling({ at }: { at: { stage: LiveStage; part: number } | null }) {
  return (
    <span className="text-zinc-500 dark:text-zinc-400">
      {at?.stage === 'search' ? '手順を探しています' : '残りのコマを読んでいます'} <span className="inline-block w-10 text-right font-mono tabular-nums">{Math.round((at?.part ?? 0) * 100)}%</span>
    </span>
  );
}

/** What the camera sees, as in a mirror when it faces the solver: for the eye only, the frames read are not turned. */
function CameraPicture({ source, ready, busy, hidden }: { source: CameraSource | null; ready: boolean; busy: boolean; hidden: boolean }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const at = place.current;
    if (!source || !at) return;
    const { preview } = source;
    at.append(preview);
    if (preview instanceof HTMLVideoElement) void preview.play().catch(() => {});
    return () => preview.remove();
  }, [source]);
  return (
    <div data-ui="CameraSolve.picture" className={`relative size-[var(--picture)] shrink-0 ${hidden ? 'hidden' : ''}`}>
      <div ref={place} aria-hidden="true" className={`flex h-full items-center justify-center transition-opacity *:max-h-full *:max-w-full *:rounded-xl *:object-contain *:ring-3 ${busy ? 'opacity-0' : ''} ${source?.facing === 'front' ? '*:-scale-x-100' : ''} ${ready ? '*:ring-emerald-500' : '*:ring-transparent'}`} />
      {busy && <span className="absolute inset-0 flex items-center justify-center"><Loader className="size-6 text-[#43bd89]" /></span>}
    </div>
  );
}

const FACINGS: readonly { value: CameraFacing; label: string }[] = [{ value: 'front', label: '前面' }, { value: 'back', label: '背面' }];
const WAYS: readonly { value: CameraWay; label: string }[] = [{ value: 'native', label: 'アプリ' }, { value: 'page', label: 'ウェブ' }];

const viewName = ({ ratio, seen }: CameraChoice) => `${ratio === '1:1' ? '正方形' : lies(ratio) ? '横長' : '縦長'} ${degreesText(seen)}`;
/** The camera's views by shape and degrees, the best one first, and 標準. */
function viewOptions(cameras: readonly PhoneCamera[], facing: CameraFacing, upright: boolean): { value: CameraWidth; label: string }[] {
  const standard = standardView(cameras, facing);
  const views = viewsOf(cameras, facing, upright).map((choice) => ({ value: choice.ratio as CameraWidth, label: viewName(choice) }));
  return [...(views.length ? views : [{ value: 'wide' as const, label: '広い' }]), { value: 'standard', label: `標準${standard ? ` ${degreesText(standard.seen)}` : ''}` }];
}

function Settings({ settings, native, news, upright, onReadAgain }: { settings: ReturnType<typeof getCameraSettings>; native: boolean; news: CameraNews; upright: boolean; onReadAgain: (name: string) => void }) {
  const views = useMemo(() => viewOptions(news.cameras ?? [], settings.facing, upright), [news.cameras, settings.facing, upright]);
  const { opened } = news;
  const best: CameraWidth = news.cameras?.length ? widestView(news.cameras, settings.facing, upright)?.ratio ?? 'standard' : 'wide';
  const [kept, setKept] = useState<KeptSolves | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!native) return;
    let here = true;
    void CameraFrames.kept().then((found) => { if (here) setKept(found); }).catch(() => {});
    return () => { here = false; };
  }, [native]);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  const forget = async () => {
    if (!asking) {
      setAsking(true);
      return;
    }
    setAsking(false);
    await CameraFrames.forget();
    setKept(await CameraFrames.kept());
  };
  return (
    <SettingsGroup>
      <SettingRow label="カメラ">
        <Segmented label="カメラ" value={settings.facing} options={FACINGS} onChange={(facing) => setCameraSettings({ facing })} />
      </SettingRow>
      {native && settings.way === 'native' && (
        <SettingRow label="画角" detail={opened?.seen ? `今 ${degreesText(opened.seen)}` : '今 -'}>
          <Select label="画角" className="w-42" value={views.some(({ value }) => value === settings.view) ? settings.view : best} options={views}
            // The best one is kept as such, for a screen that stands another way.
            onChange={(view) => setCameraSettings({ view: view === best && view !== 'standard' ? 'wide' : view })} />
        </SettingRow>
      )}
      {native && (
        <SettingRow label="取り込み方" detail="コマの抜け方を比べるための切り替えです。" wrapDetail>
          <Segmented label="取り込み方" value={settings.way} options={WAYS} onChange={(way) => setCameraSettings({ way })} />
        </SettingRow>
      )}
      {native && (
        <div className="flex min-h-14 items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p id="camera-keep" className="text-sm font-medium">読めなかったソルブの映像を端末に残す</p>
            <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">「違う」を選んだソルブも残します。この端末の外には送りません。</p>
          </div>
          <Switch checked={settings.keepFrames} onChange={(keepFrames) => setCameraSettings({ keepFrames })} labelledBy="camera-keep" />
        </div>
      )}
      {native && kept && (kept.solves > 0 || settings.keepFrames) && (
        <SettingRow label="残した映像" detail={kept.solves ? `${kept.solves} ソルブ、${sizeText(kept.bytes)}` : 'ありません'}>
          <button type="button" onClick={() => void forget()} disabled={!kept.solves} className={`${buttonClass('secondary', 'sm')} min-w-36`}>{asking ? 'もう一度押すと消えます' : 'すべて消す'}</button>
        </SettingRow>
      )}
      {native && kept && <KeptSolveRows names={kept.names} onRead={onReadAgain} />}
    </SettingsGroup>
  );
}

const sizeText = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;

function Result({ over, scramble, onNext, onAgain }: { over: Over; scramble: string | null; onNext: () => void; onAgain: () => void }) {
  const { result, otherScramble, row, solvedAt, scrambleHolding } = over;
  const { frames, read } = result;
  // +2 and DNF are set here until it is kept, then on what is kept.
  const [record, setRecord] = useState(over.record);
  const link = useMemo(() => (read ? solveLink(record, SITE) : null), [read, record]);
  const kept = useRef(false);
  const penalize = (changed: SolveRecord) => {
    setRecord(changed);
    if (kept.current) saveSolve(changed).catch((error) => console.warn('The penalty could not be kept', error));
  };
  const [keeping, setKeeping] = useState<'keeping' | 'kept' | 'failed' | null>(null);
  const about = useMemo(() => ({
    scramble: scramble ?? '', scrambleHolding, solvedAt, hand: result.hand, problem: result.problem, clockMs: result.ms, mirrored: result.mirrored, measures: row.measures, read: read && { ...read, start: [...read.start] },
  }), [scramble, scrambleHolding, solvedAt, result, read, row]);
  const settle = useCallback((right: boolean) => {
    if (!frames) return;
    if (right) {
      frames.keeper.close();
      return;
    }
    setKeeping('keeping');
    keepSolve(frames, about).then(() => setKeeping('kept'), (error) => {
      console.warn('The frames could not be kept', error);
      setKeeping('failed');
    }).finally(() => frames.keeper.close());
  }, [frames, about]);
  // Unread, its frames are kept at once; left without a word, they are let go of.
  const settled = useRef(false);
  const answer = useCallback((right: boolean) => {
    if (settled.current) return;
    settled.current = true;
    settle(right);
  }, [settle]);
  useEffect(() => {
    if (read) return;
    const timer = setTimeout(() => answer(false), 0);
    return () => clearTimeout(timer);
  }, [read, answer]);
  useEffect(() => () => { if (!settled.current) frames?.keeper.close(); }, [frames]);

  const words = { keeping: '映像を端末に残しています', kept: '映像を端末に残しました', failed: '映像を残せませんでした' };
  const said = !read ? UNREAD[result.problem ?? 'fault'] : otherScramble ? OTHER_SCRAMBLE : null;
  const note = frames && <p role="status" className="h-5 text-center text-xs leading-5 text-zinc-500 dark:text-zinc-400">{keeping && words[keeping]}</p>;
  return (
    <div data-ui="CameraSolve.result" className="space-y-3">
      <SolveResult record={record} label={read ? 'カメラで読んだソルブ' : '手順を読めなかったソルブ'} lead={<RecordLead record={record} star={false} />} arrive
        penalty={<PenaltyButtons record={record} onChange={penalize} />}
        scrambleAction={<button type="button" onClick={onAgain} className={buttonClass('secondary', 'sm')}>{'もう一度'}</button>}
        actions={(
          <div className="space-y-3">
            {said && <p data-ui="CameraSolve.said" role="status" className="whitespace-pre-line text-center text-sm font-medium leading-6 text-amber-800 dark:text-amber-200">{said}</p>}
            <ReadVerdict record={record} link={link} read={!!read} again="次のソルブ" onAgain={onNext} onKept={() => { kept.current = true; }} onVerdict={read ? answer : undefined} />
            {note}
          </div>
        )} />
      <div className="mx-auto w-full max-w-3xl wide:max-w-6xl"><CameraMeasures /></div>
    </div>
  );
}
