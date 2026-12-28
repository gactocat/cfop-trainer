'use client';

import { useState } from 'react';
import type { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { CUBE_COLOURS, fitsTop, type CubeColour } from '@/lib/smart-cube/holding';
import { AppModal } from './AppModal';
import { COLOUR_LABEL } from './CubeColourMark';
import { INSPECTION_SECONDS, type InspectionSeconds } from '@/lib/solve/inspection';
import { GearIcon, NOTICE_TEXT, Segmented, SettingRow, SettingsGroup, TOUCH_TARGET } from './ui';
import { selectionHaptic } from '@/lib/haptics';

type Settings = ReturnType<typeof useSolveSettings>;
type InspectionChoice = 'off' | `${InspectionSeconds}`;

/**
 * A face's colour, chosen from the cube's six as squares of that colour
 * (those that do not fit dimmed): the solve's scramble orientation and the
 * smart cube's holding alike.
 */
export function Swatches({ label, value, allowed, onPick, disabled = false }: {
  label: string;
  value: CubeColour;
  allowed: (colour: CubeColour) => boolean;
  onPick: (colour: CubeColour) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  return (
    <div data-ui="Swatches" role="radiogroup" aria-label={label} className="flex items-center gap-part">
      <span className="w-10 shrink-0 text-note font-medium text-faint">{label}</span>
      <span className="flex flex-wrap gap-item pointer-coarse:gap-part">
        {CUBE_COLOURS.map((colour) => {
          const on = colour === value;
          const ok = allowed(colour);
          return (
            <button
              key={colour}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={t(COLOUR_LABEL[colour])}
              title={t(COLOUR_LABEL[colour])}
              disabled={disabled || !ok}
              onClick={() => {
                if (!on) selectionHaptic();
                onPick(colour);
              }}
              className={`${TOUCH_TARGET} size-control rounded-control border transition disabled:cursor-not-allowed disabled:opacity-25 ${on
                ? 'border-zinc-900 ring-2 ring-zinc-900 ring-offset-2 ring-offset-white dark:border-zinc-100 dark:ring-zinc-100 dark:ring-offset-zinc-900'
                : 'border-zinc-300 dark:border-zinc-600'}`}
              style={{ backgroundColor: STICKER_COLOURS[colour] }}
            />
          );
        })}
      </span>
    </div>
  );
}

// How the cube is held for the scramble (the colours of the top and front
// faces; a front colour must sit beside the top one) and the inspection
// (off, 15 or 45 seconds, one choice so the row keeps its size), as setting
// rows like the top page's. The cross colour is read from
// each solve.
function SolveSettingsForm({ settings }: { settings: Settings }) {
  const { t } = useT();
  const readOnly = !settings.writable;
  return (
    <div data-ui="SolveSettingsForm" className="space-y-part">
      <SettingsGroup>
        <SettingRow label={t('solve.settings.scramble')} info="solve.settings.scramble" stacked>
          <div className="space-y-part">
            <Swatches label={t('solve.settings.top')} value={settings.top} allowed={() => true}
              onPick={(top) => settings.set({ top })} disabled={readOnly} />
            <Swatches label={t('solve.settings.front')} value={settings.front} allowed={(colour) => fitsTop(settings.top, colour)}
              onPick={(front) => settings.set({ front })} disabled={readOnly} />
          </div>
        </SettingRow>
        <SettingRow label={t('solve.settings.inspection')} info="solve.settings.inspection">
          <Segmented<InspectionChoice>
            label={t('solve.settings.inspection')}
            value={settings.inspection ? String(settings.inspectionSeconds) as InspectionChoice : 'off'}
            onChange={(choice) => settings.set(choice === 'off'
              ? { inspection: false }
              : { inspection: true, inspectionSeconds: Number(choice) as InspectionSeconds })}
            options={[
              { value: 'off', label: t('solve.settings.inspection.off'), disabled: readOnly },
              ...INSPECTION_SECONDS.map((seconds) => ({
                value: String(seconds) as InspectionChoice,
                label: t('solve.settings.inspection.seconds', { seconds }),
                disabled: readOnly,
              })),
            ]}
          />
        </SettingRow>
      </SettingsGroup>
      {readOnly && <p className={`px-pair text-read ${NOTICE_TEXT}`}>{t('solve.settings.readOnly')}</p>}
    </div>
  );
}


// The solve's settings, behind a gear beside the scramble: how the cube is
// held for the scramble and the inspection. The gear is off while an
// attempt runs; the dialog itself holds the timers back (data-app-overlay).
export function SolveSettingsButton({ settings, disabled, className }: { settings: Settings; disabled: boolean; className: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={disabled}
        aria-label={t('solve.settings.title')} title={t('solve.settings.title')} aria-haspopup="dialog" className={className}>
        <GearIcon />
      </button>
      {open && (
        <AppModal title={t('solve.settings.title')} onClose={() => setOpen(false)}>
          <SolveSettingsForm settings={settings} />
        </AppModal>
      )}
    </>
  );
}
