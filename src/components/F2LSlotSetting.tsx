'use client';

import { useMounted } from '@/hooks/useMounted';
import { useCubeTop, useF2LSlot } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { F2L_SLOT_PLACES, slotColours, slotPairs, type F2LSlotPlace } from '@/lib/f2l-slot';
import { COLOUR_NAME, JoinedColours } from './CubeColourMark';
import { InfoTip } from './InfoTip';
import { Segmented } from './ui';

const PLACE_NAME: Record<F2LSlotPlace, MessageKey> = {
  FR: 'settings.f2lSlot.place.FR',
  BR: 'settings.f2lSlot.place.BR',
  FL: 'settings.f2lSlot.place.FL',
  BL: 'settings.f2lSlot.place.BL',
};

/** The slot's two colours, each pair as a solve's stages show it, round the bottom chosen; shared by the list and practice. */
export function F2LSlotColours() {
  const { t } = useT();
  const mounted = useMounted();
  const { slot, setSlot } = useF2LSlot();
  // The four slots round the bottom chosen; before hydration, those of the default.
  const { top } = useCubeTop('f2l');
  return (
    <Segmented
      label={t('settings.f2lSlot.coloursAria')}
      swatches
      value={mounted ? slot.colours : null}
      onChange={(colours) => setSlot({ colours })}
      options={slotPairs(mounted ? top : 'yellow').map((colours) => ({
        value: colours,
        icon: <JoinedColours colours={slotColours(colours)} />,
        name: slotColours(colours).map((colour) => t(COLOUR_NAME[colour])).join('-'),
      }))}
    />
  );
}

/** The slot's place on the cube as it is held (FR, BR, FL, BL), chosen in practice only. */
export function F2LSlotPlaces() {
  const { t } = useT();
  const mounted = useMounted();
  const { slot, setSlot } = useF2LSlot();
  return (
    <Segmented
      label={t('settings.f2lSlot.placeAria')}
      value={mounted ? slot.place : null}
      onChange={(place) => setSlot({ place })}
      options={F2L_SLOT_PLACES.map((place) => ({ value: place, label: place, name: t(PLACE_NAME[place]) }))}
    />
  );
}

// The slot's colours as the F2L list's selection tools show them beside the
// AUF: its name, then the four pairs. The list draws every case in front-right.
export function F2LSlotSetting({ className = '' }: { className?: string }) {
  const { t } = useT();
  return (
    <div data-ui="F2LSlotSetting" className={`flex flex-wrap items-center gap-item ${className}`}>
      <span className="flex items-center gap-pair text-read font-medium">
        {t('settings.f2lSlot.title')}
        <InfoTip help="list.f2lSlot" />
      </span>
      <F2LSlotColours />
    </div>
  );
}
