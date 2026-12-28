'use client';

import Link from '@/components/LocaleLink';
import { useMemo } from 'react';
import { getPllDefinition } from '@/data/pll-definitions';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { useAlgorithms } from '@/hooks/useAlgorithms';
import { usePllRandomSelection } from '@/hooks/usePllRandomSelection';
import { useT } from '@/hooks/useT';
import { uniquePresets } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { presetsUnlisted } from '@/lib/storage';
import { type PllId } from '@/types/pll';
import { AlgorithmForm } from './AlgorithmForm';
import { CaseDetail, caseOrder, type CaseView } from './CaseDetail';
import { CaseNeighbours } from './CaseNeighbours';
import { Pll3DPlayer } from './Pll3DPlayer';
import { PllLLView } from './PllLLView';
import { LINK } from './ui';

interface PllDetailProps {
  pllId: PllId;
  /** The case's page, or its times (a page under it). */
  view?: CaseView;
}

export function PllDetail({ pllId, view }: PllDetailProps) {
  const { t } = useT();
  const def = getPllDefinition(pllId);
  const { ready, all, starredFor, add, update, setStar, remove, removeTime } = useAlgorithms();
  const selection = usePllRandomSelection();
  const records = useMemo(() => caseOrder(all.filter((r) => r.pllId === pllId)), [all, pllId]);
  const star = ready ? records.find((r) => r.isStarred) ?? null : null;
  // Before the list is read (or with every algorithm deleted), the case is shown by its first preset.
  const shown = star ?? (() => { const { auf, rest } = splitAuf(PRESET_ALGORITHMS[pllId][0]); return { auf, algorithm: rest }; })();

  if (!def) {
    return (
      <div className="space-y-area">
        <p>{t('pll.detail.notFound', { id: pllId })}</p>
        <Link href="/pll" className={`${LINK} text-read underline`}>
          {t('pll.detail.backToAll')}
        </Link>
      </div>
    );
  }

  return (
    <CaseDetail
      view={view}
      practice="pll"
      caseId={pllId}
      name={def.name}
      ready={ready}
      records={records}
      presets={uniquePresets(PRESET_ALGORITHMS[pllId].map(splitAuf))}
      presetsPending={records.length === 0 && presetsUnlisted()}
      figure={<PllLLView pllId={pllId} auf={shown.auf} algorithm={shown.algorithm} size={224} />}
      player={(record, onPlayer, onDrawn) => <Pll3DPlayer algorithm={record.algorithm} auf={record.auf} className="size-full" onPlayer={onPlayer} onDrawn={onDrawn} />}
      neighbours={<CaseNeighbours practice="pll" caseId={pllId} selected={selection.ready ? selection.selected : null} figure={(id, px) => {
        const s = ready ? starredFor(id as PllId) : null;
        // As the list's card draws it.
        return <PllLLView pllId={id as PllId} auf={s?.auf ?? 'U0'} algorithm={s?.algorithm} size={px} />;
      }} />}
      form={({ record, onSubmit, onCancel }) => (
        <AlgorithmForm pllId={pllId} initialValue={record?.algorithm} initialAuf={record?.auf}
          submitLabel={record ? t('common.update') : undefined} onSubmit={onSubmit} onCancel={onCancel} />
      )}
      onAdd={(algorithm, auf) => add({ pllId, auf, algorithm })}
      onUpdate={update}
      onSetStar={setStar}
      onRemove={remove}
      onRemoveTime={removeTime}
    />
  );
}
