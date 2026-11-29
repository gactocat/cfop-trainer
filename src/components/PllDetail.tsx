'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { getPllDefinition } from '@/data/pll-definitions';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { useAlgorithms } from '@/hooks/useAlgorithms';
import { useT } from '@/hooks/useT';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { type PllId } from '@/types/pll';
import { AlgorithmForm } from './AlgorithmForm';
import { CASE_CUBE, CaseDetail, caseOrder } from './CaseDetail';
import { Pll3DPlayer } from './Pll3DPlayer';
import { PllLLView } from './PllLLView';
import { LINK } from './ui';

interface PllDetailProps {
  pllId: PllId;
}

export function PllDetail({ pllId }: PllDetailProps) {
  const { t } = useT();
  const def = getPllDefinition(pllId);
  const { ready, all, add, update, setStar, remove, removeTime } = useAlgorithms();
  const records = useMemo(() => caseOrder(all.filter((r) => r.pllId === pllId)), [all, pllId]);
  const star = ready ? records.find((r) => r.isStarred) ?? null : null;
  // Before the list is read (or with every algorithm deleted), the case is shown by its first preset.
  const shown = star ?? (() => { const { auf, rest } = splitAuf(PRESET_ALGORITHMS[pllId][0]); return { auf, algorithm: rest }; })();

  if (!def) {
    return (
      <div className="space-y-4">
        <p>{t('pll.detail.notFound', { id: pllId })}</p>
        <Link href="/pll" className={`${LINK} text-sm`}>
          {t('pll.detail.backToAll')}
        </Link>
      </div>
    );
  }

  return (
    <CaseDetail
      practice="pll"
      caseId={pllId}
      name={def.name}
      ready={ready}
      records={records}
      flat={<PllLLView pllId={pllId} auf={shown.auf} algorithm={shown.algorithm} size={224} />}
      cube={<Pll3DPlayer algorithm={shown.algorithm} auf={shown.auf} className={CASE_CUBE} />}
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
