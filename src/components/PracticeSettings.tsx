'use client';

import { useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePracticeOptions } from '@/hooks/usePracticeRound';
import { useSmartCube, useSmartCubeSettings } from '@/hooks/useSmartCube';
import { setPracticeFront, useCubeTop, usePracticeSettings } from '@/hooks/usePracticeSettings';
import { usePracticeMode } from '@/hooks/useTrainerMode';
import { useT } from '@/hooks/useT';
import { isCubeFlavor, trainerFlavor } from '@/lib/practice-mode';
import { AUTO_NEXT_SECONDS, DEFAULT_AUTO_NEXT_SECONDS, setAutoNext, setAutoNextSeconds, setMeasureRecognition } from '@/lib/practice-settings-store';
import { fitsTop, frontFor, holdingColours, oppositeColour } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { unsupportedReason } from '@/lib/smart-cube-store';
import { AppModal } from './AppModal';
import { AufStartToggle } from './AufStartToggle';
import { F2LSlotColours, F2LSlotPlaces } from './F2LSlotSetting';
import { CubeStatusText } from './SmartCubePanel';
import { Swatches } from './SolveSettings';
import { CubeConnection } from './SolveToolbar';
import { TrainerModeToggle } from './TrainerModeToggle';
import { GearIcon, SettingRow, SettingsGroup, Slider, Switch } from './ui';

/** Random practice draws from the selected cases; case practice repeats one case. */
export type PracticeScope = 'random' | 'case';

/**
 * How the cube is held while practising, chosen as the solve's scramble
 * orientation is: the top colour, any of six and the same setting as the
 * list's (F2L shows its bottom, the cross, opposite it), and for OLL and
 * PLL the front colour beside it. A front that no longer fits the top gives
 * way (frontFor). F2L has no front: its slot turns the cube about the top
 * (F2LSlotChoice).
 */
function HoldingSwatches({ practice }: { practice: TrainerPractice }) {
  const { t } = useT();
  const { holding } = useSmartCubeSettings();
  const { top, setTop } = useCubeTop(practice);
  const front = frontFor(top, holdingColours(holding).front);
  if (practice === 'f2l') {
    return (
      <Swatches label={t('settings.cubeColour.bottom')} value={oppositeColour(top)} allowed={() => true}
        onPick={(bottom) => setTop(oppositeColour(bottom))} />
    );
  }
  return (
    <div className="space-y-part">
      <Swatches label={t('solve.settings.top')} value={top} allowed={() => true} onPick={setTop} />
      <Swatches label={t('solve.settings.front')} value={front} allowed={(colour) => fitsTop(top, colour)}
        onPick={(next) => setPracticeFront(top, next, holding)} />
    </div>
  );
}

/** F2L's slot: its colours (shared with the list) and its place on the cube as it is held. */
function F2LSlotChoice() {
  return (
    <div data-ui="F2LSlotChoice" className="flex flex-wrap items-center gap-item">
      <F2LSlotColours />
      <F2LSlotPlaces />
    </div>
  );
}

// How to practise, as setting rows like the top page's: the smart cube, the
// mode (with or without setup), how the cube is held (for F2L, the bottom
// and the slot), the AUF, and for random practice, with a
// cube whether recognition is timed apart and whether to take each selected
// case once. Kept as chosen (mode, AUF and recognition in the practice settings,
// with a cube, whether the result goes on to the next case by itself and
// after how long (case practice too, where Next is Retry), the holding and
// each-once on this device); a change
// takes effect with the next case (at once while a case waits).
function PracticeSettingsForm({ practice, scope }: { practice: TrainerPractice; scope: PracticeScope }) {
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
        // Why this browser cannot connect one, and what can: in full.
        wrapDetail={mounted && !connected && unsupportedReason() !== null}
      >
        {mounted && <CubeConnection />}
      </SettingRow>
      <SettingRow
        label={t('practice.mode.title')}
        info={connected ? 'practice.settings.setupCube' : scope === 'case' ? 'practice.settings.setupCase' : 'practice.settings.setup'}
      >
        <TrainerModeToggle />
      </SettingRow>
      {/* Always shown: the setup, the 3D cube and a smart cube's turns all follow it. */}
      <SettingRow label={t('smartCube.holding.title')} info="practice.settings.holding" stacked>
        <HoldingSwatches practice={practice} />
      </SettingRow>
      {practice === 'f2l' && (
        <SettingRow label={t('settings.f2lSlot.title')} info="practice.settings.f2lSlot" stacked>
          <F2LSlotChoice />
        </SettingRow>
      )}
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
      {/* As recognition: only with a smart cube, its choice kept meanwhile. The wait's row stays while
          the switch is off, faded, so the dialog keeps its height. */}
      {isCubeFlavor(flavor) && (
        <>
          <SettingRow label={t('practice.autoNext.label')} info="practice.settings.autoNext">
            {(labelId) => <Switch checked={mounted && settings.autoNext === true} onChange={setAutoNext} labelledBy={labelId} />}
          </SettingRow>
          <SettingRow label={t('practice.autoNext.wait')}>
            {(labelId) => (
              <Slider values={AUTO_NEXT_SECONDS} value={settings.autoNextSeconds ?? DEFAULT_AUTO_NEXT_SECONDS} onChange={setAutoNextSeconds}
                format={(seconds) => `${seconds.toFixed(1)}s`} labelledBy={labelId} disabled={!mounted || settings.autoNext !== true} />
            )}
          </SettingRow>
        </>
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
export function PracticeSettingsButton({ practice, scope, className }: { practice: TrainerPractice; scope: PracticeScope; className: string }) {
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
          <PracticeSettingsForm practice={practice} scope={scope} />
        </AppModal>
      )}
    </>
  );
}
