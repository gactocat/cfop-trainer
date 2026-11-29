'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { casePracticePath, caseTimesPath } from '@/lib/practice-pages';
import type { Practice } from '@/types/practice';
import { AlgorithmRow } from './AlgorithmRow';
import { CASE_CUBE, usePlayThrough, type PlayedPlayer } from './CasePlayback';
import { HeaderPageLink } from './HeaderPageLink';
import { SmartSolveHistory } from './SmartSolveHistory';
import { RecordsIcon } from './SolveRecordsButton';
import { TimeHistoryPanel } from './TimeHistoryPanel';
import { AlgorithmsIcon, buttonClass, CARD, CubeIcon, Icon, Panel } from './ui';

const PlusIcon = () => <Icon className="size-3.5"><path d="M12 5v14M5 12h14" /></Icon>;
const PracticeIcon = () => <Icon><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></Icon>;

/** A case's page, or the page under it with its times. */
export type CaseView = 'case' | 'times';

/**
 * A case's page, the same for PLL, OLL and F2L: in the app header, the
 * case's times (an icon, once it has any, opening them as a page under
 * this one: `view` 'times') and Practice, which opens the practice of the
 * starred algorithm ("Practice" in either language); the case (Panel,
 * named Case) as its list shows it (`figure`: the last layer from above,
 * an F2L case as a still 3D cube); the case's algorithms (Panel, named
 * Algorithms; Add at its right), the starred first; and its smart cube solves, when there
 * are any. A row's play button turns the figure, in its place and at its
 * size, into a 3D cube (`player`, for that record) that plays the
 * algorithm from the case; a stop, the end of it or another row's play
 * brings the figure back or plays that one instead. `records` are the
 * case's, in the order shown; `form` is the case's algorithm form, empty
 * to add one or filled to edit one.
 */
export function CaseDetail<R extends CaseAlgorithm>({
  view = 'case', practice, caseId, name, ready, records, figure, player, note, form, onAdd, onUpdate, onSetStar, onRemove, onRemoveTime,
}: {
  view?: CaseView;
  practice: Practice;
  caseId: string;
  name: string;
  ready: boolean;
  records: R[];
  figure: ReactNode;
  /** The case as a 3D cube with the record's algorithm to play, which tells its player (once on the page) to `onPlayer`. */
  player: (record: R, onPlayer: (player: PlayedPlayer | null) => void) => ReactNode;
  /** A line under the case (where its presets come from). */
  note?: ReactNode;
  form: (props: { record: R | null; onSubmit: (algorithm: string, auf: R['auf']) => void; onCancel: () => void }) => ReactNode;
  onAdd: (algorithm: string, auf: R['auf']) => void;
  onSetStar: (id: string) => void;
  onRemove: (id: string) => void;
  onRemoveTime: (id: string, timeId: string) => void;
  onUpdate: (id: string, patch: { algorithm: string; auf: R['auf'] }) => void;
}) {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [played, setPlayed] = useState<PlayedPlayer | null>(null);
  const star = records.find((r) => r.isStarred) ?? null;
  const playing = records.find((r) => r.id === playingId) ?? null;
  usePlayThrough(playing && played, useCallback(() => setPlayingId(null), []));

  if (view === 'times') return <TimeHistoryPanel practice={practice} ready={ready} records={records} onRemove={onRemoveTime} />;

  const practiceLabel = t('detail.practice');
  const header = (
    <HeaderPageLink label={t('detail.times')} icon={<RecordsIcon />} href={caseTimesPath(practice, caseId)}
      show={records.some((r) => r.times.length > 0)}
      action={star ? (
        <Link data-ui="CaseDetail.practice" href={casePracticePath(practice, caseId, star.id)} title={practiceLabel} className={buttonClass('primary')}>
          <PracticeIcon />
          {practiceLabel}
        </Link>
      ) : (
        <button type="button" data-ui="CaseDetail.practice" disabled className={buttonClass('primary')}>
          <PracticeIcon />
          {practiceLabel}
        </button>
      )} />
  );

  return (
    <div data-ui="CaseDetail" className="mx-auto w-full max-w-3xl space-y-4 sm:space-y-6">
      {/* The header shows the case's name; the heading stays for screen readers. */}
      <h1 className="sr-only">{name}</h1>
      {header}

      <Panel title={t('detail.case')} icon={<CubeIcon />}>
        <div data-ui="CaseDetail.cube" className="flex flex-col items-center gap-3 pb-1">
          <div className={`relative ${CASE_CUBE}`}>
            {/* The figure stays under the 3D cube until it is drawn, so the place is never empty. */}
            <div className={`flex size-full items-center justify-center ${playing && played ? 'invisible' : ''}`}>{figure}</div>
            {playing && (
              <div key={playing.id} data-ui="CaseDetail.player" className="absolute inset-0">
                {player(playing, setPlayed)}
              </div>
            )}
          </div>
          {note}
        </div>
      </Panel>

      <Panel title={t('detail.algorithms')} icon={<AlgorithmsIcon />} action={!adding && (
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
        {ready && (records.length === 0 ? (
          !adding && <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">{t('detail.noAlgorithms')}</p>
        ) : (
          <ul data-ui="CaseDetail.algorithms" className={`${CARD} divide-y divide-zinc-100 dark:divide-zinc-800`}>
            {records.map((record) => (
              <AlgorithmRow key={record.id} record={record} practice={practice}
                playing={record.id === playing?.id}
                onPlay={() => setPlayingId((id) => (id === record.id ? null : record.id))}
                onSetStar={onSetStar} onRemove={onRemove}
                editForm={(r, done) => form({
                  record: r,
                  onSubmit: (algorithm, auf) => { onUpdate(r.id, { algorithm, auf }); done(); },
                  onCancel: done,
                })} />
            ))}
          </ul>
        ))}
      </Panel>

      <SmartSolveHistory practice={practice} caseId={caseId} />
    </div>
  );
}

/** A case's records in the order its page lists them: the starred first, then as they were added. */
export function caseOrder<R extends CaseAlgorithm>(records: R[]): R[] {
  return records.slice().sort((a, b) => {
    if (a.isStarred !== b.isStarred) return a.isStarred ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}
