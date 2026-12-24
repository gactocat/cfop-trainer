'use client';

import { useState, type ReactNode } from 'react';
import { useAufDisplay } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { prefixAuf } from '@/lib/f2l-auf';
import { bestSeconds, formatSeconds } from '@/lib/stats';
import type { Practice } from '@/types/practice';
import { Tokens } from './CubeSteps';
import { DeleteIcon, EditIcon, iconButtonClass, MarkChip, PlayIcon, StarIcon, StopIcon, StopwatchIcon } from './ui';
import { selectionHaptic } from '@/lib/haptics';
import { warmCube3D } from '@/lib/cube-colors';

const STARRED: Record<Practice, MessageKey> = {
  pll: 'algRow.starredOnlyOnePll',
  oll: 'algRow.starredOnlyOneOll',
  f2l: 'algRow.starredOnlyOneF2l',
};

/**
 * The moves as the cube plays them, one a word, when they can be told
 * apart that way: not a group repeated (`(R U)2`) or a commutator, which
 * play more moves than they are written with.
 */
function playedTokens(moves: string, count: number): string[] | null {
  const tokens = moves.trim().split(/\s+/);
  if (tokens.length !== count || tokens.some((token) => /\)\d|[[\],:]/.test(token))) return null;
  return tokens;
}

/**
 * One algorithm of a case, a row of the case page's list: the star, its
 * moves (with its AUF as the list shows it) and its best time when it has
 * times, then what can be done with it, icons only: play it on the case's
 * cube (`onPlay`, in green; a stop while it is `playing`), edit and delete
 * (its times are the case's, on a page of their own). While it is on the cube,
 * `progress` (the moves made of how many) dims the moves made and
 * underlines the next, where they can be read one a word. The star is a button
 * on the others only; the starred one is a mark. `editForm` is the case's
 * form, filled with the record, for editing it in place.
 */
export function AlgorithmRow<R extends CaseAlgorithm>({ record, practice, playing, progress = null, onPlay, onSetStar, onRemove, editForm }: {
  record: R;
  practice: Practice;
  playing: boolean;
  progress?: { step: number; last: number } | null;
  onPlay: () => void;
  onSetStar: (id: string) => void;
  onRemove: (id: string) => void;
  editForm: (record: R, done: () => void) => ReactNode;
}) {
  const { t } = useT();
  const { aufDisplay } = useAufDisplay(practice);
  const [editing, setEditing] = useState(false);
  const best = bestSeconds(record.times);
  const timed = record.times.length > 0;
  // The cube plays the body when the AUF is drawn on it, the AUF and the body when it leads the moves.
  const written = aufDisplay === 'cube' ? record.algorithm : prefixAuf(record.auf, record.algorithm);
  const tokens = progress && playedTokens(written, progress.last);
  const moves = tokens ? <Tokens tokens={tokens} done={progress.step} /> : written;

  return (
    <li data-ui="AlgorithmRow" className="px-2 py-2 sm:px-3">
      <div className="flex items-start gap-2">
        {record.isStarred ? (
          <span role="img" aria-label={t(STARRED[practice])} title={t(STARRED[practice])}
            className="inline-flex size-7 shrink-0 items-center justify-center text-amber-500 dark:text-amber-400">
            <StarIcon filled />
          </span>
        ) : (
          <button type="button" onClick={() => { selectionHaptic(); onSetStar(record.id); }} aria-label={t('algRow.setAsStarred')} title={t('algRow.setAsStarred')}
            className={iconButtonClass('ghost', false, 'sm')}>
            <StarIcon filled={false} />
          </button>
        )}

        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="py-0.5">{editForm(record, () => setEditing(false))}</div>
          ) : (
            <>
              <p data-ui="AlgorithmRow.moves" translate="no" className="font-mono text-sm leading-7 break-words text-zinc-900 dark:text-zinc-50">
                {aufDisplay === 'cube' ? (
                  <>
                    {record.auf !== 'U0' && <MarkChip className="mr-2 align-[1px]">{record.auf}</MarkChip>}
                    {moves}
                  </>
                ) : moves}
              </p>
              {timed && (
                // The best time, as text: no fill, so it does not look like a button.
                <p title={t('common.best')} className="-mt-0.5 mb-0.5 inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                  <StopwatchIcon className="size-3.5 text-zinc-400 dark:text-zinc-500" />
                  <span className="sr-only">{t('common.best')} </span>
                  {formatSeconds(best)}
                </p>
              )}
            </>
          )}
        </div>

        {!editing && (
          <div className="flex shrink-0 items-center">
            <button type="button" data-ui="AlgorithmRow.play" onClick={onPlay} aria-pressed={playing}
              // Play shows the 3D cube: its code starts loading as the press begins.
              onPointerDown={playing ? undefined : warmCube3D}
              aria-label={t(playing ? 'algRow.stop' : 'algRow.play')} title={t(playing ? 'algRow.stop' : 'algRow.play')}
              className={iconButtonClass('ghostAccent', playing, 'sm')}>
              {playing ? <StopIcon /> : <PlayIcon />}
            </button>
            <button type="button" onClick={() => setEditing(true)} aria-label={t('common.edit')} title={t('common.edit')}
              className={iconButtonClass('ghost', false, 'sm')}>
              <EditIcon />
            </button>
            <button type="button" onClick={() => { if (confirm(t('algRow.confirmDelete'))) onRemove(record.id); }}
              aria-label={t('common.delete')} title={t('common.delete')}
              className={iconButtonClass('ghost', false, 'sm')}>
              <DeleteIcon />
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
