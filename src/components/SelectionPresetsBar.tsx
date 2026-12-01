'use client';

import { useState, type FormEvent } from 'react';
import { useT } from '@/hooks/useT';
import type { SelectionPreset } from '@/lib/selection-presets-store';
import { AppModal } from './AppModal';
import { buttonClass, DeleteIcon, iconButtonClass, INPUT, SaveIcon, Select } from './ui';

interface SelectionPresetsBarProps<Id extends string> {
  presets: SelectionPreset<Id>[];
  selected: Set<Id>;
  onLoad: (ids: Id[]) => void;
  onSave: (name: string, ids: Id[]) => void;
  onDelete: (presetId: string) => void;
  className?: string;
}

function sameSet<Id>(a: Set<Id>, b: Id[]): boolean {
  return a.size === b.length && b.every((id) => a.has(id));
}

// A list's saved sets of cases, among its selection tools: the sets as a
// Select (as the language is picked), then Save and Delete as icons. All three are always
// there, disabled when they have nothing to act on, so the row keeps its
// shape with or without sets. Naming a set and deleting one are asked in the
// app's dialogs.
export function SelectionPresetsBar<Id extends string>({
  presets,
  selected,
  onLoad,
  onSave,
  onDelete,
  className = '',
}: SelectionPresetsBarProps<Id>) {
  const { t } = useT();
  const [dialog, setDialog] = useState<'save' | 'delete' | null>(null);

  // The set whose cases are exactly the current selection, if any. Drives the
  // Select's value and which set Delete targets, with no local state to fall
  // out of sync.
  const active = presets.find((p) => sameSet(selected, p.ids));
  const deleteLabel = active ? t('selection.deleteSet', { name: active.name }) : t('selection.deleteTitle');

  return (
    <div data-ui="SelectionPresetsBar" className={`flex items-center gap-2 ${className}`}>
      <Select
        label={t('selection.savedSetsAria')}
        value={active?.id ?? null}
        placeholder={t('selection.savedSets')}
        disabled={presets.length === 0}
        options={presets.map((p) => ({ value: p.id, label: `${p.name} (${p.ids.length})` }))}
        onChange={(id) => {
          const preset = presets.find((p) => p.id === id);
          if (preset) onLoad(preset.ids);
        }}
        className="min-w-0 flex-1 sm:w-44 sm:flex-none"
      />
      <button type="button" data-ui="SelectionPresetsBar.save" disabled={selected.size === 0}
        aria-label={t('selection.save')} title={t('selection.save')}
        onClick={() => setDialog('save')} className={iconButtonClass('outline')}>
        <SaveIcon />
      </button>
      <button type="button" data-ui="SelectionPresetsBar.delete" disabled={!active}
        aria-label={deleteLabel} title={deleteLabel}
        onClick={() => setDialog('delete')} className={iconButtonClass('outline')}>
        <DeleteIcon />
      </button>
      {dialog === 'save' && (
        <SaveDialog
          initialName={active?.name ?? ''}
          names={presets.map((p) => p.name)}
          onClose={() => setDialog(null)}
          onSave={(name) => {
            setDialog(null);
            onSave(name, [...selected]);
          }}
        />
      )}
      {dialog === 'delete' && active && (
        <AppModal title={t('selection.deleteTitle')} onClose={() => setDialog(null)}>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('selection.confirmDelete', { name: active.name })}</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setDialog(null)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button type="button" data-ui="SelectionPresetsBar.deleteConfirm" className={buttonClass('danger')}
              onClick={() => {
                setDialog(null);
                onDelete(active.id);
              }}>
              {t('common.delete')}
            </button>
          </div>
        </AppModal>
      )}
    </div>
  );
}

// The selected cases' name, typed in the app's dialog. A name already in use
// replaces that set (the store's save), which the line under the box says,
// in a place kept for it.
function SaveDialog({ initialName, names, onClose, onSave }: {
  initialName: string;
  names: string[];
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (trimmed) onSave(trimmed);
  };
  return (
    <AppModal title={t('selection.saveTitle')} onClose={onClose}>
      <form data-ui="SelectionPresetsBar.saveDialog" onSubmit={submit}>
        <label className="block text-sm font-medium">
          {t('selection.name')}
          <input type="text" data-dialog-focus required maxLength={60} autoComplete="off" enterKeyHint="done"
            value={name} onChange={(event) => setName(event.target.value)} className={`${INPUT} mt-1 font-normal`} />
        </label>
        <p className={`mt-1.5 min-h-4 text-xs leading-4 text-zinc-500 dark:text-zinc-400 ${names.includes(trimmed) ? '' : 'invisible'}`}>
          {t('selection.saveReplaces')}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass('secondary')}>{t('common.cancel')}</button>
          <button type="submit" disabled={!trimmed} className={buttonClass('primary')}>{t('common.save')}</button>
        </div>
      </form>
    </AppModal>
  );
}
