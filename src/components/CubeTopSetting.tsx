'use client';

import { useMounted } from '@/hooks/useMounted';
import { useCubeTop } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import { CUBE_COLOURS, oppositeColour } from '@/lib/smart-cube/holding';
import type { Practice } from '@/types/practice';
import { COLOUR_LABEL, JoinedColours } from './CubeColourMark';
import { InfoTip } from './InfoTip';
import { Segmented } from './ui';

/**
 * The list's cube colour, one of six: F2L's bottom (its cross), OLL's and
 * PLL's top. The same setting as the practice's (PracticeSettings), shown
 * as the slot's colours are.
 */
export function CubeColourChoice({ practice }: { practice: Practice }) {
  const { t } = useT();
  const mounted = useMounted();
  const { top, setTop } = useCubeTop(practice);
  const f2l = practice === 'f2l';
  return (
    <Segmented
      swatches
      label={t(f2l ? 'settings.cubeColour.bottom' : 'settings.cubeColour.top')}
      value={mounted ? (f2l ? oppositeColour(top) : top) : null}
      onChange={(colour) => setTop(f2l ? oppositeColour(colour) : colour)}
      options={CUBE_COLOURS.map((colour) => ({ value: colour, icon: <JoinedColours colours={[colour]} />, name: t(COLOUR_LABEL[colour]) }))}
    />
  );
}

// The list's cube colour as its selection tools show it beside the AUF (and
// F2L's slot): its name, then the six colours.
export function CubeTopSetting({ practice, className = '' }: { practice: Practice; className?: string }) {
  const { t } = useT();
  const f2l = practice === 'f2l';
  return (
    <div data-ui="CubeTopSetting" className={`flex flex-wrap items-center gap-item ${className}`}>
      <span className="flex items-center gap-pair text-read font-medium">
        {t(f2l ? 'settings.cubeColour.bottom' : 'settings.cubeColour.top')}
        <InfoTip help={f2l ? 'list.f2lBottom' : 'list.cubeTop'} />
      </span>
      <CubeColourChoice practice={practice} />
    </div>
  );
}
