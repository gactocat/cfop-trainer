'use client';

import { useState, type FormEvent } from 'react';
import type { CaseSets } from '@/hooks/useCaseSets';
import { useSetWords } from '@/hooks/useSetWords';
import { track } from '@/lib/analytics';
import { nextLook, SET_COLORS, SET_ICONS, type CaseSet, type SetColor, type SetIcon } from '@/lib/case-sets';
import type { Practice } from '@/types/practice';
import { AppModal } from './AppModal';
import { SET_FILL, SetMark } from './CaseSetMarks';
import { buttonClass, INPUT, Segmented } from './ui';

/**
 * An own set's name, colour and icon: a new one's, with `cases` in it
 * (`holds` says so), or `set`'s, which is deleted here too (asked in place).
 * The line under the name says what is in the way, or `holds`, and the one
 * under the icons which set has the icon already; both have their place kept.
 */
export function CaseSetDialog({ sets, set, cases, holds = '', practice, onCreated, onClose }: {
  sets: CaseSets;
  set?: CaseSet;
  cases: readonly string[];
  holds?: string;
  practice: Practice;
  onCreated?: () => void;
  onClose: () => void;
}) {
  const { t, setName } = useSetWords();
  const [name, setNameText] = useState(set?.name ?? '');
  const [look, setLook] = useState(() => (set ? { color: set.color as SetColor, icon: set.icon as SetIcon } : nextLook(sets.sets)));
  const [deleting, setDeleting] = useState(false);
  const trimmed = name.trim();
  const others = sets.sets.filter((other) => other.id !== set?.id);
  const taken = others.some((other) => setName(other) === trimmed || other.name === trimmed);
  const sameIcon = others.find((other) => other.icon === look.icon);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || taken) return;
    if (set) sets.edit(set.id, trimmed, look);
    else { sets.create(trimmed, look, cases); onCreated?.(); }
    track('case_set_saved', { practice, cases: set ? set.ids.length : cases.length, updated: !!set });
    onClose();
  };
  if (set && deleting) {
    return (
      <AppModal title={t('sets.edit', { name: set.name })} onClose={onClose}>
        <p className="break-words text-sm text-zinc-600 dark:text-zinc-300">{t('sets.confirmDelete', { name: set.name })}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setDeleting(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
          <button type="button" data-ui="CaseSetDialog.deleteConfirm" onClick={() => { sets.remove(set.id); onClose(); }} className={buttonClass('danger')}>{t('sets.delete')}</button>
        </div>
      </AppModal>
    );
  }
  return (
    <AppModal title={set ? t('sets.edit', { name: set.name }) : t('sets.new')} onClose={onClose}>
      <form data-ui="CaseSetDialog" onSubmit={submit}>
        <label className="block text-sm font-medium">
          {t('sets.name')}
          <input type="text" data-dialog-focus required maxLength={60} autoComplete="off" enterKeyHint="done"
            value={name} onChange={(event) => setNameText(event.target.value)} className={`${INPUT} mt-1 font-normal`} />
        </label>
        <p role="status" className="mt-1.5 min-h-4 text-xs leading-4 text-zinc-500 dark:text-zinc-400">{taken ? t('sets.nameTaken') : holds}</p>
        <div className="mt-3 flex flex-wrap gap-x-8 gap-y-4">
          <div>
            <div className="mb-1 text-sm font-medium">{t('sets.color')}</div>
            <Segmented label={t('sets.color')} value={look.color} onChange={(color) => setLook({ ...look, color })}
              options={SET_COLORS.map((color) => ({ value: color, name: t(`sets.color.${color}`), icon: <span className={`size-4 rounded-full ${SET_FILL[color]}`} /> }))} />
          </div>
          <div>
            <div className="mb-1 text-sm font-medium">{t('sets.icon')}</div>
            {/* Two rows of four at every width. */}
            <Segmented label={t('sets.icon')} value={look.icon} onChange={(icon) => setLook({ ...look, icon })} className="w-[154px]"
              options={SET_ICONS.map((icon) => ({ value: icon, name: t(`sets.icon.${icon}`), icon: <SetMark look={{ color: look.color, icon }} /> }))} />
          </div>
        </div>
        <p className="mt-1.5 min-h-4 text-xs leading-4 text-zinc-500 dark:text-zinc-400">{sameIcon ? t('sets.iconTaken', { name: setName(sameIcon) }) : ''}</p>
        <div className="mt-3 flex items-center gap-2">
          {set && <button type="button" data-ui="CaseSetDialog.delete" onClick={() => setDeleting(true)} className={`${buttonClass('danger')} mr-auto`}>{t('sets.delete')}</button>}
          <button type="button" onClick={onClose} className={`${buttonClass('secondary')} ${set ? '' : 'ml-auto'}`}>{t('common.cancel')}</button>
          <button type="submit" disabled={!trimmed || taken} className={buttonClass('primary')}>{t(set ? 'common.save' : 'sets.create')}</button>
        </div>
      </form>
    </AppModal>
  );
}
