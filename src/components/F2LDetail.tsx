'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useT } from '@/hooks/useT';
import { splitF2LAuf } from '@/lib/f2l-auf';
import type { F2LId } from '@/types/f2l';
import { CASE_CUBE, CaseDetail, caseOrder } from './CaseDetail';
import { F2L3DPlayer } from './F2L3DPlayer';
import { F2LAlgorithmForm } from './F2LAlgorithmForm';
import { LINK } from './ui';

interface F2LDetailProps {
  f2lId: F2LId;
}

export function F2LDetail({ f2lId }: F2LDetailProps) {
  const { t } = useT();
  const def = getF2LDefinition(f2lId);
  const { ready, all, add, update, setStar, remove, removeTime } = useF2LAlgorithms();
  const records = useMemo(() => caseOrder(all.filter((r) => r.f2lId === f2lId)), [all, f2lId]);
  const star = ready ? records.find((r) => r.isStarred) ?? null : null;

  if (!def) {
    return (
      <div className="space-y-4">
        <p>{t('f2l.detail.notFound', { id: f2lId })}</p>
        <Link href="/f2l" className={`${LINK} text-sm`}>
          {t('f2l.detail.backToAll')}
        </Link>
      </div>
    );
  }

  // Before the list is read (or with every algorithm deleted), the case is shown by its first preset.
  const shown = star ?? (() => { const { auf, rest } = splitF2LAuf(def.primaryAlg); return { auf, algorithm: rest }; })();
  return (
    <CaseDetail
      practice="f2l"
      caseId={f2lId}
      name={t('common.f2lCase', { number: def.number })}
      ready={ready}
      records={records}
      cube={<F2L3DPlayer algorithm={shown.algorithm} setupAlg={def.setupAlg} auf={shown.auf} className={CASE_CUBE} />}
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
