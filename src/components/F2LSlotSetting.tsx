'use client';

import { useMounted } from '@/hooks/useMounted';
import { useF2LSlot } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { F2L_SLOT_COLOURS, F2L_SLOT_PLACES, slotColours, type F2LSlotPlace } from '@/lib/f2l-slot';
import { COLOUR_NAME, JoinedColours } from './CubeColourMark';
import { InfoTip } from './InfoTip';
import { Segmented } from './ui';

const PLACE_NAME: Record<F2LSlotPlace, MessageKey> = {
  FR: 'settings.f2lSlot.place.FR',
  BR: 'settings.f2lSlot.place.BR',
  FL: 'settings.f2lSlot.place.FL',
  BL: 'settings.f2lSlot.place.BL',
};

// Where the F2L list and its case pages draw each pair, as the list's
// selection tools show it beside the AUF: its name, then the slot's two
// colours (each pair as a solve's stages show it) and its place (FR, ...).
export function F2LSlotSetting({ className = '' }: { className?: string }) {
  const { t } = useT();
  const mounted = useMounted();
  const { slot, setSlot } = useF2LSlot();
  return (
    <div data-ui="F2LSlotSetting" className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span className="flex items-center gap-1 text-sm font-medium">
        {t('settings.f2lSlot.title')}
        <InfoTip help="list.f2lSlot" />
      </span>
      <Segmented
        label={t('settings.f2lSlot.coloursAria')}
        value={mounted ? slot.colours : null}
        onChange={(colours) => setSlot({ colours })}
        options={F2L_SLOT_COLOURS.map((colours) => ({
          value: colours,
          icon: <JoinedColours colours={slotColours(colours)} />,
          name: slotColours(colours).map((colour) => t(COLOUR_NAME[colour])).join('-'),
        }))}
      />
      <Segmented
        label={t('settings.f2lSlot.placeAria')}
        value={mounted ? slot.place : null}
        onChange={(place) => setSlot({ place })}
        options={F2L_SLOT_PLACES.map((place) => ({ value: place, label: place, name: t(PLACE_NAME[place]) }))}
      />
    </div>
  );
}
