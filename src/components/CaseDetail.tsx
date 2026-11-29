'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { casePracticePath } from '@/lib/practice-pages';
import type { Practice } from '@/types/practice';
import { AlgorithmRow } from './AlgorithmRow';
import { SmartSolveHistory } from './SmartSolveHistory';
import { AlgorithmsIcon, buttonClass, CARD, CubeIcon, Icon, Panel, Segmented } from './ui';

type CubeView = '2d' | '3d';

/** The case's 3D cube (the player's own element): as large as fits a phone with its steps and Practice in view. */
export const CASE_CUBE = 'size-64 sm:size-72';

const PlusIcon = () => <Icon className="size-3.5"><path d="M12 5v14M5 12h14" /></Icon>;

/**
 * A case's page, the same for PLL, OLL and F2L: the case (Panel, named
 * Case) as a 3D cube that steps through the starred algorithm (`cube`, the
 * player with its steps) or, for the last layer, as seen from above
 * (`flat`, shown first; 2D / 3D at the panel's right); Practice, which
 * opens the practice of the starred algorithm; the case's algorithms
 * (Panel, named Algorithms; Add at its right), the starred first; and its
 * smart cube solves, when there are any. `records` are the case's, in the
 * order shown; `form` is the case's algorithm form, empty to add one or
 * filled to edit one.
 */
export function CaseDetail<R extends CaseAlgorithm>({
  practice, caseId, name, ready, records, cube, flat, note, form, onAdd, onUpdate, onSetStar, onRemove, onRemoveTime,
}: {
  practice: Practice;
  caseId: string;
  name: string;
  ready: boolean;
  records: R[];
  cube: ReactNode;
  flat?: ReactNode;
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
  const [view, setView] = useState<CubeView>(flat ? '2d' : '3d');
  const [adding, setAdding] = useState(false);
  const star = records.find((r) => r.isStarred) ?? null;

  return (
    <div data-ui="CaseDetail" className="mx-auto w-full max-w-3xl space-y-4 sm:space-y-6">
      {/* The header shows the case's name; the heading stays for screen readers. */}
      <h1 className="sr-only">{name}</h1>

      <Panel title={t('detail.case')} icon={<CubeIcon />} action={flat && (
        <Segmented label={t('detail.cubeView')} value={view} onChange={setView}
          options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]} />
      )}>
        <div data-ui="CaseDetail.cube" className="flex flex-col items-center gap-3 pb-1">
          {view === '2d' && flat ? flat : cube}
          {note}
        </div>
      </Panel>

      <div className="flex justify-center">
        {star ? (
          <Link data-ui="CaseDetail.practice" href={casePracticePath(practice, caseId, star.id)} className={`${buttonClass('primary')} min-w-32`}>
            {t('detail.practice')}
          </Link>
        ) : (
          <button type="button" disabled className={`${buttonClass('primary')} min-w-32`}>{t('detail.practice')}</button>
        )}
      </div>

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
                onSetStar={onSetStar} onRemove={onRemove} onRemoveTime={onRemoveTime}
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
