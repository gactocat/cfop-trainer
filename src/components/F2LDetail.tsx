'use client';

import Link from '@/components/LocaleLink';
import { useMemo } from 'react';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useF2LRandomSelection } from '@/hooks/useF2LRandomSelection';
import { useT } from '@/hooks/useT';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { uniquePresets } from '@/lib/algorithm-presets';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { presetsUnlisted } from '@/lib/f2l-storage';
import type { F2LId } from '@/types/f2l';
import { CaseDetail, caseOrder, type CaseView } from './CaseDetail';
import { CaseNeighbours } from './CaseNeighbours';
import { F2L3DPlayer } from './F2L3DPlayer';
import { F2LAlgorithmForm } from './F2LAlgorithmForm';
import { LINK } from './ui';

interface F2LDetailProps {
  f2lId: F2LId;
  /** The case's page, or its times (a page under it). */
  view?: CaseView;
}

export function F2LDetail({ f2lId, view }: F2LDetailProps) {
  const { t } = useT();
  const def = getF2LDefinition(f2lId);
  const { ready, all, starredFor, add, update, setStar, remove, removeTime } = useF2LAlgorithms();
  const selection = useF2LRandomSelection();
  const records = useMemo(() => caseOrder(all.filter((r) => r.f2lId === f2lId)), [all, f2lId]);
  const star = ready ? records.find((r) => r.isStarred) ?? null : null;

  if (!def) {
    return (
      <div className="space-y-area">
        <p>{t('f2l.detail.notFound', { id: f2lId })}</p>
        <Link href="/f2l" className={`${LINK} text-read underline`}>
          {t('f2l.detail.backToAll')}
        </Link>
      </div>
    );
  }

  // Before the list is read (or with every algorithm deleted), the case is shown by its first preset.
  const shown = star ?? (() => { const { auf, rest } = splitF2LAuf(def.primaryAlg); return { auf, algorithm: rest }; })();
  return (
    <CaseDetail
      view={view}
      practice="f2l"
      caseId={f2lId}
      name={t('common.f2lCase', { number: def.number })}
      ready={ready}
      records={records}
      presets={uniquePresets(F2L_PRESET_ALGORITHMS[f2lId].map(splitF2LAuf))}
      presetsPending={records.length === 0 && presetsUnlisted()}
      // F2L is drawn in 3D in its list as well: its pieces sit on the sides, which a view from above would hide.
      // Its card's picture, grown (CaseMorph) and in the 3D cube's light, until the 3D cube is drawn over it.
      figure={<F2L3DPlayer algorithm={shown.algorithm} setupAlg={def.setupAlg} auf={shown.auf} className="size-full" flatUntilDrawn />}
      player={(record, onPlayer, onDrawn) => (
        <F2L3DPlayer algorithm={record.algorithm} setupAlg={def.setupAlg} auf={record.auf} className="size-full" onPlayer={onPlayer} onDrawn={onDrawn} />
      )}
      neighbours={<CaseNeighbours practice="f2l" caseId={f2lId} selected={selection.ready ? selection.selected : null} figure={(id) => {
        const d = getF2LDefinition(id as F2LId);
        const s = ready ? starredFor(id as F2LId) : null;
        // As the list's card draws it.
        return d && <F2L3DPlayer algorithm={s?.algorithm ?? d.primaryAlg} setupAlg={d.setupAlg} auf={s?.auf ?? 'U0'} flat className="size-full" />;
      }} />}
      form={({ record, onSubmit, onCancel }) => (
        <F2LAlgorithmForm f2lId={f2lId} initialValue={record?.algorithm} initialAuf={record?.auf}
          submitLabel={record ? t('common.update') : undefined} onSubmit={onSubmit} onCancel={onCancel} />
      )}
      onAdd={(algorithm, auf) => add({ f2lId, algorithm, auf })}
      onUpdate={update}
      onSetStar={setStar}
      onRemove={remove}
      onRemoveTime={removeTime}
    />
  );
}
