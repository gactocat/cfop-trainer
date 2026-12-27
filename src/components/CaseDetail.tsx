'use client';

import Link from '@/components/LocaleLink';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import { wordsOf } from '@/i18n/words';
import type { CaseAlgorithm, PresetAlgorithm } from '@/lib/algorithm-presets';
import { track } from '@/lib/analytics';
import { forgetCubeRecords } from '@/lib/forget-cube-records';
import { casePracticePath, caseTimesPath } from '@/lib/practice-pages';
import type { Practice } from '@/types/practice';
import { AlgorithmRow } from './AlgorithmRow';
import { CaseLabelButton } from './CaseLabelMenus';
import { CaseTimePage } from './CaseTimePage';
import { CASE_CUBE, useCasePlayback, type PlaybackStart, type PlayedPlayer } from './CasePlayback';
import { StepButtons } from './CubeSteps';
import { HeaderPageLink } from './HeaderPageLink';
import { RecordsIcon } from './SolveRecordsButton';
import { TimeHistoryPanel } from './TimeHistoryPanel';
import { AlgorithmsIcon, buttonClass, CARD, CubeIcon, Icon, Panel, primaryIconButtonClass, StopwatchIcon } from './ui';
import { StripPortal, useSideStrip } from './SideStrip';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';

const PlusIcon = () => <Icon className="size-3.5"><path d="M12 5v14M5 12h14" /></Icon>;

/** A case's page, the page under it with its times, or one of them. */
export type CaseView = 'case' | 'times' | 'time';

/**
 * A case's page, the same for PLL, OLL and F2L: in the app header, the
 * case's times (an icon, once it has any, opening them as a page under
 * this one: `view` 'times', and one of them under those: 'time') and Timer (a stopwatch), which opens the practice of the
 * starred algorithm ("Timer" in every language); the case (Panel,
 * named Case) as its list shows it (`figure`: the last layer from above,
 * an F2L case as a still 3D cube); the case's algorithms (Panel, named
 * Algorithms; Add at its right), the starred first. A row's play button turns the figure, in its place and at its
 * size, into a 3D cube (`player`, for that record) that plays the
 * algorithm from the case and stays, at its end or where it was stopped,
 * until the page is left; the row's play then plays it from the start
 * again, another row's plays that one instead. What is on show stays until
 * the new cube is drawn. Under the cube, the
 * solve's step buttons (StepButtons, with the ends and play / pause) step
 * it a move at a time, pausing a play, whenever it is on (the first step is
 * the case as it was); with none on, play or a step forward opens the last
 * played (or the starred). `records` are the
 * case's, in the order shown; `form` is the case's algorithm form, empty
 * to add one or filled to edit one.
 *
 * Until the saved list is read (the prerendered page, and while the session
 * is checked), and while a new list's presets are not listed yet
 * (`presetsPending`), the page shows the case as a new list has it: its
 * `presets`, the first starred. Search engines read them from the HTML; a
 * new visitor sees the same page before and after. AccountBoundary hides it
 * from anyone with data of their own (see display-init-script.ts).
 */
export function CaseDetail<R extends CaseAlgorithm>({
  view = 'case', practice, caseId, name, ready, records: saved, presets, presetsPending, figure, player: cubeOf, neighbours, form, onAdd, onUpdate, onSetStar, onRemove, onRemoveTime,
}: {
  view?: CaseView;
  practice: Practice;
  caseId: string;
  name: string;
  ready: boolean;
  records: R[];
  presets: readonly PresetAlgorithm[];
  presetsPending: boolean;
  figure: ReactNode;
  /** The case as a 3D cube with the record's algorithm to play, which tells its player (once on the page) to `onPlayer`, and `onDrawn` once it is drawn. */
  player: (record: R, onPlayer: (player: PlayedPlayer | null) => void, onDrawn: () => void) => ReactNode;
  /** Links to the cases before and after this one (CaseNeighbours), between the case and its algorithms. */
  neighbours: ReactNode;
  form: (props: { record: R | null; onSubmit: (algorithm: string, auf: R['auf']) => void; onCancel: () => void }) => ReactNode;
  onAdd: (algorithm: string, auf: R['auf']) => void;
  onSetStar: (id: string) => void;
  onRemove: (id: string) => void;
  onRemoveTime: (id: string, timeId: string) => void;
  onUpdate: (id: string, patch: { algorithm: string; auf: R['auf'] }) => void;
}) {
  const { t, locale } = useT();
  // The case's times are known once the saved data is read (the iOS app's, or an account's, comes a moment later).
  const { mode } = usePersistence();
  const stored = ready && mode !== 'boot' && mode !== 'loading';
  const preview = !stored || presetsPending;
  const shownPresets = useMemo(() => presetRecords(presets) as R[], [presets]);
  const records = preview ? shownPresets : saved;
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (view === 'case') track('case_detail_viewed', { practice, case_id: caseId });
  }, [view, practice, caseId]);
  // An algorithm goes with its times and the cube's records of them.
  const remove = (id: string) => {
    const record = saved.find((r) => r.id === id);
    if (record) void forgetCubeRecords(practice, caseId, record);
    onRemove(id);
  };
  const setStar = (id: string) => {
    track('algorithm_starred', { practice, case_id: caseId });
    onSetStar(id);
  };
  // The record on the 3D cube and how its playback began; the last one, for the controls with none on it.
  const [active, setActive] = useState<Active | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const [played, setPlayed] = useState<{ cube: number; player: PlayedPlayer } | null>(null);
  const star = records.find((r) => r.isStarred) ?? null;
  // One played while the page showed the presets (preview) goes on as the saved record of the same algorithm.
  const recordOf = (id: string | null | undefined) => {
    const found = records.find((r) => r.id === id);
    const preset = found ? null : shownPresets.find((r) => r.id === id);
    return found ?? (preset && records.find((r) => r.algorithm === preset.algorithm && r.auf === preset.auf)) ?? null;
  };
  const playing = recordOf(active?.id);
  const under = playing && recordOf(active?.under?.id);
  const player = playing && played?.cube === active?.cube ? played?.player ?? null : null;
  const target = playing ?? recordOf(lastId) ?? star ?? records[0] ?? null;
  // Kept as it stands, so a cube made again (scrolled away and back) comes back so and does not play again by itself.
  const cube = active?.cube;
  const onStand = useCallback((begin: PlaybackStart) => {
    setActive((value) => (value && value.cube === cube && value.begin !== begin ? { ...value, begin } : value));
  }, [cube]);
  const playback = useCasePlayback(player, active?.begin ?? 'play', onStand, useCallback(() => setActive(null), []));
  // A cube of its own each time: what is on show stays, at rest, until that is drawn.
  const open = (id: string, begin: PlaybackStart) => {
    player?.pause();
    setActive((value) => {
      const under = value?.drawn ? { id: value.id, cube: value.cube } : value?.under ?? null;
      return { id, begin, cube: (value?.cube ?? played?.cube ?? 0) + 1, drawn: false, under, fromFigure: !under };
    });
    setLastId(id);
  };
  const onPlayer = (cube: number, player: PlayedPlayer | null) => {
    setPlayed((value) => (player ? { cube, player } : value?.cube === cube ? null : value));
    // Taken off the page (scrolled away, or to be made again): the figure is back until it is drawn.
    if (!player) setActive((value) => (value?.cube === cube ? { ...value, drawn: false } : value?.under?.cube === cube ? { ...value, under: null } : value));
  };
  const onDrawn = (cube: number) => setActive((value) => (value?.cube === cube ? { ...value, drawn: true, under: null } : value));
  // With no cube played the moves are not counted yet: the next step, the last or play opens the target's.
  const stepping = playing !== null && playback.ready;
  const moving = stepping ? playback.playing : active?.begin === 'play';
  // A row's play, or its stop while it plays: stopped where it stands (not made yet, the figure is still there, or another's cube, whose place it takes at its start).
  const playRow = (id: string) => {
    if (id !== playing?.id) open(id, 'play');
    else if (stepping) (moving ? playback.toggle : playback.replay)();
    else if (moving && under) playback.go(0);
    else if (moving) setActive(null);
    else open(id, 'play');
  };
  const stepCount = stepping ? playback.last : target ? Infinity : 0;

  // iPhone Duo's side strip: Timer, the page's primary button, at its foot.
  const strip = useSideStrip();
  if (view === 'times') return <TimeHistoryPanel practice={practice} caseId={caseId} ready={ready} records={saved} />;
  if (view === 'time') return <CaseTimePage practice={practice} caseId={caseId} name={name} ready={ready} records={saved} onRemove={onRemoveTime} />;

  const timerLabel = t('detail.timer');
  const caption = wordsOf(locale).captions[`${practice}/${caseId}`];
  const header = (
    <HeaderPageLink label={t('detail.times')} icon={<RecordsIcon />} href={caseTimesPath(practice, caseId)}
      show={stored ? records.some((r) => r.times.length > 0) : null}
      action={strip ? undefined : preview ? (
        <button type="button" data-ui="CaseDetail.practice" className={buttonClass('primary')}>
          <StopwatchIcon />
          {timerLabel}
        </button>
      ) : star ? (
        <Link data-ui="CaseDetail.practice" href={casePracticePath(practice, caseId, star.id)} title={timerLabel} className={buttonClass('primary')}>
          <StopwatchIcon />
          {timerLabel}
        </Link>
      ) : (
        <button type="button" data-ui="CaseDetail.practice" disabled className={buttonClass('primary')}>
          <StopwatchIcon />
          {timerLabel}
        </button>
      )} />
  );

  const stripTimer = strip && (
    <StripPortal primary>
      {preview ? (
        <button type="button" data-ui="CaseDetail.practice" aria-label={timerLabel} title={timerLabel} className={primaryIconButtonClass()}>
          <StopwatchIcon />
        </button>
      ) : star ? (
        <Link data-ui="CaseDetail.practice" href={casePracticePath(practice, caseId, star.id)} aria-label={timerLabel} title={timerLabel} className={primaryIconButtonClass()}>
          <StopwatchIcon />
        </Link>
      ) : (
        <button type="button" data-ui="CaseDetail.practice" disabled aria-label={timerLabel} title={timerLabel} className={primaryIconButtonClass()}>
          <StopwatchIcon />
        </button>
      )}
    </StripPortal>
  );

  return (
    <div data-ui="CaseDetail" className="mx-auto w-full max-w-3xl space-y-4 sm:space-y-6">
      {/* The header shows the case's name; the heading stays for screen readers. */}
      <h1 className="sr-only">{name}</h1>
      {header}
      {stripTimer}

      <Panel title={t('detail.case')} icon={<CubeIcon />} action={<CaseLabelButton practice={practice} caseId={caseId} name={name} />}>
        <div data-ui="CaseDetail.cube" className="flex flex-col items-center gap-3 pb-1">
          <div className={`relative ${CASE_CUBE}`}>
            {/* The figure, or the cube played before, stays until the 3D cube is drawn and changes places with it in one frame: the place is never empty, and the two are never seen over each other. */}
            {/* The case's picture is its card's in the list, grown (CaseMorph); F2L's is drawn flat as its card until its 3D cube is drawn. */}
            <div className={`flex size-full items-center justify-center ${playing && (active?.drawn || under) ? 'invisible' : ''}`}>
              <CaseMorph name={caseMorphName(practice, caseId)} className={practice === 'f2l' ? 'size-full' : undefined}>{figure}</CaseMorph>
            </div>
            {active && playing && [{ record: playing, cube: active.cube, shown: active.drawn }, ...(under && active.under ? [{ record: under, cube: active.under.cube, shown: true }] : [])].map(({ record, cube, shown }) => (
              <div key={cube} data-ui={cube === active.cube ? 'CaseDetail.player' : undefined}
                // From the last layer seen from above to the cube seen from its corner: it settles into its size.
                className={`absolute inset-0 ${!shown ? 'opacity-0' : practice !== 'f2l' && cube === active.cube && active.fromFigure ? 'motion-safe:animate-[case-cube-in_140ms_ease-out]' : ''}`}>
                {cubeOf(record, (made) => onPlayer(cube, made), () => onDrawn(cube))}
              </div>
            ))}
          </div>
          <StepButtons step={stepping ? playback.step : 0} last={stepCount} ends
            go={(to) => { if (playing) playback.go(to); else if (target) open(target.id, to); }}
            play={{
              playing: stepping && playback.playing,
              disabled: !target,
              toggle: () => { if (playing) playback.toggle(); else if (target) open(target.id, 'play'); },
            }} />
          {/* The case in one sentence (i18n/case-captions.ts), as the cube's caption: lines of about one length, but Japanese's as full as they go (docs/i18n.md). */}
          {caption && <p data-ui="CaseDetail.summary" className={`max-w-md px-1 text-center ${locale === 'ja' ? '' : 'text-balance'} text-sm leading-6 text-zinc-500 dark:text-zinc-400`}>{caption}</p>}
        </div>
      </Panel>

      {neighbours}

      <Panel title={t('detail.algorithms')} info="case.algorithms" icon={<AlgorithmsIcon />} action={!adding && (
        <button type="button" onClick={() => setAdding(true)} className={buttonClass('secondary', 'sm')}>
          <PlusIcon />
          {t('detail.add')}
        </button>
      )}>
        {adding && (
          <div className={`${CARD} mb-3 p-3`}>
            {form({
              record: null,
              onSubmit: (algorithm, auf) => { onAdd(algorithm, auf); setAdding(false); },
              onCancel: () => setAdding(false),
            })}
          </div>
        )}
        {records.length === 0 ? (
          !adding && <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">{t('detail.noAlgorithms')}</p>
        ) : (
          <ul data-ui="CaseDetail.algorithms" className={`${CARD} divide-y divide-zinc-100 dark:divide-zinc-800`}>
            {records.map((record) => (
              <AlgorithmRow key={record.id} record={record} practice={practice}
                playing={moving && record.id === playing?.id}
                // At rest on the end, the moves read as any row's: none is dimmed for as long as the cube stays.
                progress={stepping && record.id === playing?.id && (moving || playback.step < playback.last) ? { step: playback.step, last: playback.last } : null}
                onPlay={() => playRow(record.id)}
                onSetStar={setStar} onRemove={remove}
                editForm={(r, done) => form({
                  record: r,
                  onSubmit: (algorithm, auf) => { if (r.id === playing?.id) onStand(0); onUpdate(r.id, { algorithm, auf }); done(); },
                  onCancel: done,
                })} />
            ))}
          </ul>
        )}
      </Panel>

    </div>
  );
}

/**
 * The record on the 3D cube: how its playback began (or stands), its cube (a
 * number, a new one for each opened), whether that is drawn, until it is the
 * cube still on show from the one played before, and whether it takes the
 * figure's place and not another cube's.
 */
interface Active { id: string; begin: PlaybackStart; cube: number; drawn: boolean; under: { id: string; cube: number } | null; fromFigure: boolean }

/** A new list's records of the case (listPresets), shown before the saved list is read. */
function presetRecords(presets: readonly PresetAlgorithm[]): CaseAlgorithm[] {
  return presets.map(({ auf, rest }, i) => ({
    id: `preset-${i}`, auf, algorithm: rest, times: [], isStarred: i === 0, createdAt: '', updatedAt: '',
  }));
}

/** A case's records in the order its page lists them: the starred first, then as they were added. */
export function caseOrder<R extends CaseAlgorithm>(records: R[]): R[] {
  return records.slice().sort((a, b) => {
    if (a.isStarred !== b.isStarred) return a.isStarred ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}
