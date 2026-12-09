'use client';

import { useId, useState, type FormEvent } from 'react';
import { useT } from '@/hooks/useT';
import type { SelectionPreset } from '@/lib/selection-presets-store';
import { AppModal } from './AppModal';
import { buttonClass, DeleteIcon, iconButtonClass, INPUT, SaveIcon, Select, Switch } from './ui';

interface SelectionPresetsBarProps<Id extends string> {
  presets: SelectionPreset<Id>[];
  /** The set loaded or saved last (the store's current), if any. */
  current: string | null;
  selected: Set<Id>;
  onLoad: (preset: SelectionPreset<Id>) => void;
  onSave: (name: string, ids: Id[]) => void;
  onUpdate: (presetId: string, name: string, ids: Id[]) => void;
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
//
// The set loaded (or saved) last stays chosen while cases are added to the
// selection or taken out, marked by a dot after its count, so Save updates
// it (or saves a new set, a choice in the dialog) and Delete deletes it.
// With none loaded, the set whose cases are the selection is the one chosen.
export function SelectionPresetsBar<Id extends string>({
  presets,
  current,
  selected,
  onLoad,
  onSave,
  onUpdate,
  onDelete,
  className = '',
}: SelectionPresetsBarProps<Id>) {
  const { t } = useT();
  const [dialog, setDialog] = useState<'save' | 'delete' | null>(null);

  const active = presets.find((p) => p.id === current)
    ?? (selected.size > 0 ? presets.find((p) => sameSet(selected, p.ids)) : undefined);
  const changed = !!active && !sameSet(selected, active.ids);
  const deleteLabel = active ? t('selection.deleteSet', { name: active.name }) : t('selection.deleteTitle');
  const selectLabel = t('selection.savedSetsAria');

  return (
    <div data-ui="SelectionPresetsBar" className={`flex items-center gap-2 ${className}`}>
      <Select
        label={changed ? t('selection.changed', { label: selectLabel }) : selectLabel}
        value={active?.id ?? null}
        placeholder={t('selection.savedSets')}
        disabled={presets.length === 0}
        options={presets.map((p) => ({
          value: p.id,
          label: `${p.name} (${p.ids.length})${changed && p.id === active.id ? ' •' : ''}`,
        }))}
        onChange={(id) => {
          const preset = presets.find((p) => p.id === id);
          if (preset) onLoad(preset);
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
          set={active ?? null}
          names={presets.map((p) => p.name)}
          onClose={() => setDialog(null)}
          onSave={(name) => {
            setDialog(null);
            onSave(name, [...selected]);
          }}
          onUpdate={(presetId, name) => {
            setDialog(null);
            onUpdate(presetId, name, [...selected]);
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

// The selected cases' name, typed in the app's dialog. With a set chosen it
// updates that set, its name ready to keep or change (a rename, never a new
// set); the "Save as new set" switch beside the button makes a new set and
// leaves it as it is. A name already used by another set replaces that set
// (the store's save and update). The line under the box says what will
// happen, in a place kept for it.
function SaveDialog({ set, names, onClose, onSave, onUpdate }: {
  set: { id: string; name: string } | null;
  names: string[];
  onClose: () => void;
  onSave: (name: string) => void;
  onUpdate: (presetId: string, name: string) => void;
}) {
  const { t } = useT();
  const asNewId = useId();
  const [mode, setMode] = useState<'update' | 'new'>(set ? 'update' : 'new');
  const [name, setName] = useState(set?.name ?? '');
  const trimmed = name.trim();
  const updating = !!set && mode === 'update';
  const replaces = names.includes(trimmed) && !(updating && trimmed === set.name);
  const note = replaces
    ? t('selection.saveReplaces')
    : updating && trimmed && trimmed !== set.name ? t('selection.renames', { name: set.name }) : '';
  const changeMode = (next: 'update' | 'new') => {
    setMode(next);
    // The set's own name would replace the set itself; a new set wants its own.
    if (set && next === 'new' && trimmed === set.name) setName('');
    if (set && next === 'update' && !trimmed) setName(set.name);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed) return;
    if (updating) onUpdate(set.id, trimmed);
    else onSave(trimmed);
  };
  return (
    <AppModal title={!set ? t('selection.saveTitle') : updating ? t('selection.updateThis', { name: set.name }) : t('selection.createTitle')} onClose={onClose}>
      <form data-ui="SelectionPresetsBar.saveDialog" onSubmit={submit}>
        <label className="block text-sm font-medium">
          {t('selection.name')}
          <input type="text" data-dialog-focus required maxLength={60} autoComplete="off" enterKeyHint="done"
            value={name} onChange={(event) => setName(event.target.value)} className={`${INPUT} mt-1 font-normal`} />
        </label>
        <p className={`mt-1.5 min-h-4 text-xs leading-4 text-zinc-500 dark:text-zinc-400 ${note ? '' : 'invisible'}`}>
          {note || t('selection.saveReplaces')}
        </p>
        {/* The switch stands left of the buttons, or above them on the right where the row is too narrow; its 44 px reach overhangs the row. */}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {set && (
            <label data-ui="SelectionPresetsBar.saveAsNew" className="-my-1.5 flex min-h-11 cursor-pointer select-none items-center gap-2 text-sm">
              <span id={asNewId}>{t('selection.saveAsNew')}</span>
              <Switch checked={mode === 'new'} onChange={(on) => changeMode(on ? 'new' : 'update')} labelledBy={asNewId} />
            </label>
          )}
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={onClose} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button type="submit" disabled={!trimmed} className={buttonClass('primary')}>
              {t(updating ? 'common.update' : set ? 'selection.create' : 'common.save')}
            </button>
          </div>
        </div>
      </form>
    </AppModal>
  );
}
