'use client';

import { useState, type FormEvent } from 'react';
import { labelName, type CaseLabels } from '@/hooks/useCaseLabels';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { LABEL_COLORS, LABEL_ICONS, randomLook, type CaseLabel, type LabelColor, type LabelIcon } from '@/lib/case-labels';
import type { Practice } from '@/types/practice';
import { AppModal } from './AppModal';
import { LABEL_FILL, LabelMark, privately } from './CaseLabelMarks';
import { buttonClass, INPUT_ROW, Segmented } from './ui';

/**
 * An own label's name, colour and icon: a new one's, given to `cases`
 * (`getsIt` says so), or `label`'s, which is deleted here too (asked in
 * place). The line under the name says what is in the way, or `getsIt`, and
 * the one under the icons which label has the icon already; both have their
 * place kept.
 */
export function CaseLabelDialog({ labels, label, cases, getsIt = '', practice, onCreated, onDeleted, onClose }: {
  labels: CaseLabels;
  label?: CaseLabel;
  cases: readonly string[];
  getsIt?: string;
  practice: Practice;
  /** With the new label's id. */
  onCreated?: (labelId: string) => void;
  /** Deleted, as the dialog says. */
  onDeleted?: (labelId: string) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(label?.name ?? '');
  // A new one's is drawn once, as the dialog opens.
  const [look, setLook] = useState(() => (label ? { color: label.color as LabelColor, icon: label.icon as LabelIcon } : randomLook(labels.labels)));
  const [deleting, setDeleting] = useState(false);
  const trimmed = name.trim();
  const others = labels.labels.filter((other) => other.id !== label?.id);
  const taken = others.some((other) => labelName(other, t) === trimmed || other.name === trimmed);
  const sameIcon = others.find((other) => other.icon === look.icon);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || taken) return;
    if (label) labels.edit(label.id, trimmed, look);
    else { const id = labels.create(trimmed, look, cases); onCreated?.(id); }
    track('case_set_saved', { practice, cases: label ? label.ids.length : cases.length, updated: !!label });
    onClose();
  };
  if (label && deleting) {
    return (
      <AppModal title={t('labels.edit')} roomy onClose={onClose}>
        <p {...privately(label)} className="break-words text-read text-secondary">{t('labels.confirmDelete', { name: label.name })}</p>
        <div className="mt-area flex justify-end gap-item">
          <button type="button" onClick={() => setDeleting(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
          <button type="button" data-ui="CaseLabelDialog.deleteConfirm" onClick={() => { labels.remove(label.id); onDeleted?.(label.id); onClose(); }} className={buttonClass('danger')}>{t('common.delete')}</button>
        </div>
      </AppModal>
    );
  }
  return (
    <AppModal title={t(label ? 'labels.edit' : 'labels.new')} roomy onClose={onClose}>
      <form data-ui="CaseLabelDialog" onSubmit={submit}>
        <label className="block text-read font-medium">
          {t('labels.name')}
          <input type="text" data-dialog-focus required maxLength={60} autoComplete="off" enterKeyHint="done"
            value={name} onChange={(event) => setName(event.target.value)} className={`${INPUT_ROW} mt-pair font-normal`} />
        </label>
        <p role="status" className="mt-item min-h-5 text-read text-secondary">{taken ? t('labels.nameTaken') : getsIt}</p>
        <div className="mt-part flex flex-wrap gap-x-group gap-y-area">
          <div>
            <div className="mb-pair text-read font-medium">{t('labels.color')}</div>
            <Segmented picker label={t('labels.color')} value={look.color} onChange={(color) => setLook({ ...look, color })}
              options={LABEL_COLORS.map((color) => ({ value: color, name: t(`labels.color.${color}`), icon: <span className={`size-4 rounded-full ${LABEL_FILL[color]}`} /> }))} />
          </div>
          <div>
            <div className="mb-pair text-read font-medium">{t('labels.icon')}</div>
            {/* Two rows of six at every width, as wide as the colours' one. */}
            <Segmented picker label={t('labels.icon')} value={look.icon} onChange={(icon) => setLook({ ...look, icon })} className="w-[230px] pointer-coarse:w-[254px] pointer-coarse:min-[340px]:w-[266px]"
              options={LABEL_ICONS.map((icon) => ({ value: icon, name: t(`labels.icon.${icon}`), icon: <LabelMark look={{ color: look.color, icon }} /> }))} />
          </div>
        </div>
        <p {...privately(sameIcon)} className="mt-item min-h-5 text-read text-secondary">{sameIcon ? t('labels.iconTaken', { name: labelName(sameIcon, t) }) : ''}</p>
        {/* On the narrowest phones the three buttons have less at their sides; where German or French ones still do not fit, Cancel and Save go under Delete. */}
        <div className="mt-part flex flex-wrap items-center gap-item max-[359px]:[&_button]:px-pair">
          {label && <button type="button" data-ui="CaseLabelDialog.delete" onClick={() => setDeleting(true)} className={buttonClass('danger')}>{t('common.delete')}</button>}
          <div className="ml-auto flex gap-item">
            <button type="button" onClick={onClose} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button type="submit" disabled={!trimmed || taken} className={buttonClass('primary')}>{t(label ? 'common.save' : 'labels.create')}</button>
          </div>
        </div>
      </form>
    </AppModal>
  );
}
