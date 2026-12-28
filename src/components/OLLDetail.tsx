'use client';

import Link from '@/components/LocaleLink';
import { useMemo } from 'react';
import { getOLLDefinition } from '@/data/oll-definitions';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { useOLLAlgorithms } from '@/hooks/useOLLAlgorithms';
import { useOLLRandomSelection } from '@/hooks/useOLLRandomSelection';
import { useT } from '@/hooks/useT';
import { uniquePresets } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { presetsUnlisted } from '@/lib/oll-storage';
import { type OLLId } from '@/types/oll';
import { CaseDetail, caseOrder, type CaseView } from './CaseDetail';
import { CaseNeighbours } from './CaseNeighbours';
import { OLLAlgorithmForm } from './OLLAlgorithmForm';
import { OLL3DPlayer } from './OLL3DPlayer';
import { OLLLLView } from './OLLLLView';
import { LINK } from './ui';

interface OLLDetailProps {
  ollId: OLLId;
  /** The case's page, or its times (a page under it). */
  view?: CaseView;
}

export function OLLDetail({ ollId, view }: OLLDetailProps) {
  const { t } = useT();
  const def = getOLLDefinition(ollId);
  const { ready, all, starredFor, add, update, setStar, remove, removeTime } = useOLLAlgorithms();
  const selection = useOLLRandomSelection();
  const records = useMemo(() => caseOrder(all.filter((r) => r.ollId === ollId)), [all, ollId]);
  const star = ready ? records.find((r) => r.isStarred) ?? null : null;
  // Before the list is read (or with every algorithm deleted), the case is shown by its first preset.
  const shown = star ?? (() => { const { auf, rest } = splitAuf(OLL_PRESET_ALGORITHMS[ollId][0]); return { auf, algorithm: rest }; })();

  if (!def) {
    return (
      <div className="space-y-area">
        <p>{t('oll.detail.notFound', { id: ollId })}</p>
        <Link href="/oll" className={`${LINK} text-read underline`}>
          {t('oll.detail.backToAll')}
        </Link>
      </div>
    );
  }

  return (
    <CaseDetail
      view={view}
      practice="oll"
      caseId={ollId}
      name={def.name}
      ready={ready}
      records={records}
      presets={uniquePresets(OLL_PRESET_ALGORITHMS[ollId].map(splitAuf))}
      presetsPending={records.length === 0 && presetsUnlisted()}
      figure={<OLLLLView ollId={ollId} auf={shown.auf} algorithm={shown.algorithm} size={224} />}
      player={(record, onPlayer, onDrawn) => <OLL3DPlayer algorithm={record.algorithm} auf={record.auf} className="size-full" onPlayer={onPlayer} onDrawn={onDrawn} />}
      neighbours={<CaseNeighbours practice="oll" caseId={ollId} selected={selection.ready ? selection.selected : null} figure={(id, px) => {
        const s = ready ? starredFor(id as OLLId) : null;
        // As the list's card draws it.
        return <OLLLLView ollId={id as OLLId} auf={s?.auf ?? 'U0'} algorithm={s?.algorithm} size={px} />;
      }} />}
      form={({ record, onSubmit, onCancel }) => (
        <OLLAlgorithmForm ollId={ollId} initialValue={record?.algorithm} initialAuf={record?.auf}
          submitLabel={record ? t('common.update') : undefined} onSubmit={onSubmit} onCancel={onCancel} />
      )}
      onAdd={(algorithm, auf) => add({ ollId, auf, algorithm })}
      onUpdate={update}
      onSetStar={setStar}
      onRemove={remove}
      onRemoveTime={removeTime}
    />
  );
}
