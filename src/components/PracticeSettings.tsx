'use client';

import { useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePracticeOptions } from '@/hooks/usePracticeRound';
import { useSmartCube } from '@/hooks/useSmartCube';
import { usePracticeSettings } from '@/hooks/usePracticeSettings';
import { usePracticeMode } from '@/hooks/useTrainerMode';
import { useT } from '@/hooks/useT';
import { isCubeFlavor, trainerFlavor } from '@/lib/practice-mode';
import { setMeasureRecognition } from '@/lib/practice-settings-store';
import { AppModal } from './AppModal';
import { AufStartToggle } from './AufStartToggle';
import { CubeStatusText, HoldingSwatches } from './SmartCubePanel';
import { CubeConnection } from './SolveToolbar';
import { TrainerModeToggle } from './TrainerModeToggle';
import { GearIcon, SettingRow, SettingsGroup, Switch } from './ui';

/** Random practice draws from the selected cases; case practice repeats one case. */
export type PracticeScope = 'random' | 'case';

// How to practise, as setting rows like the top page's: the smart cube, the
// mode (with or without setup), how the cube is held, the AUF, and for random practice, with a
// cube whether recognition is timed apart and whether to take each selected
// case once. Kept as chosen (mode, AUF and recognition in the practice settings,
// the holding and each-once on this device); a change
// takes effect with the next case (at once while a case waits).
function PracticeSettingsForm({ scope }: { scope: PracticeScope }) {
  const { t } = useT();
  const mounted = useMounted();
  const mode = usePracticeMode();
  const cube = useSmartCube();
  const connected = cube.status === 'connected';
  const flavor = trainerFlavor(mode, connected);
  const { eachOnce, setEachOnce } = usePracticeOptions();
  const { settings } = usePracticeSettings();
  const cubeName = cube.virtual ? t('smartCube.test.title') : cube.deviceName;
  return (
    <SettingsGroup>
      <SettingRow
        label={t('smartCube.title')}
        detail={mounted ? (connected && cubeName ? cubeName : <CubeStatusText cube={cube} />) : ' '}
      >
        {mounted && <CubeConnection />}
      </SettingRow>
      <SettingRow
        label={t('practice.mode.title')}
        info={connected ? 'practice.settings.setupCube' : scope === 'case' ? 'practice.settings.setupCase' : 'practice.settings.setup'}
      >
        <TrainerModeToggle />
      </SettingRow>
      {/* The same holding as the smart cube dialog's: the practice's cube is drawn as it is held. */}
      <SettingRow label={t('smartCube.holding.title')} info="practice.settings.holding" stacked>
        <HoldingSwatches />
      </SettingRow>
      <SettingRow label={t('practice.auf.title')} info="practice.settings.auf">
        <AufStartToggle />
      </SettingRow>
      {/* Only a smart cube times recognition: the switch is there while one is connected, its choice kept meanwhile.
          Case practice shows its known case from the start, with nothing to recognise. */}
      {isCubeFlavor(flavor) && scope === 'random' && (
        <SettingRow label={t('practice.recognition.label')} info="practice.settings.recognition">
          {(labelId) => <Switch checked={mounted && settings.measureRecognition === true} onChange={setMeasureRecognition} labelledBy={labelId} />}
        </SettingRow>
      )}
      {scope === 'random' && (
        <SettingRow label={t('practice.round.label')} info="practice.settings.round">
          {(labelId) => <Switch checked={mounted && eachOnce} onChange={setEachOnce} labelledBy={labelId} />}
        </SettingRow>
      )}
    </SettingsGroup>
  );
}

// The practice's settings, behind a gear on the case screen as the solve's
// are beside its scramble. The dialog holds the timers back (data-app-overlay).
export function PracticeSettingsButton({ scope, className }: { scope: PracticeScope; className: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        aria-label={t('trainer.setup.title')} title={t('trainer.setup.title')} aria-haspopup="dialog" className={className}>
        <GearIcon />
      </button>
      {open && (
        <AppModal title={t('trainer.setup.title')} onClose={() => setOpen(false)}>
          <PracticeSettingsForm scope={scope} />
        </AppModal>
      )}
    </>
  );
}
