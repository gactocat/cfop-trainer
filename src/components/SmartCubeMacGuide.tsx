'use client';

import { useState } from 'react';
import { useT } from '@/hooks/useT';
import { bluetoothInternalsUrl, flagsUrl, MAC_TERMINAL_COMMAND, macGuideEnvironment, type MacGuideSystem } from '@/lib/smart-cube/mac-guide';
import { CopyText, Segmented } from './ui';

type Way = 'auto' | 'app' | 'lookup';

const STEPS = 'list-decimal space-y-1 pl-4 marker:text-zinc-400 dark:marker:text-zinc-500';

// The web's ways to a GAN cube's MAC address, easiest first: let the browser
// read it (a flag), copy it from the iOS app, or look it up on this computer.
// Closed until one is picked; the browser's own pages cannot be opened from a
// site, so their addresses are copied. Rendered after mount (SmartCubePanel),
// so the user agent is known.
export function SmartCubeMacGuide() {
  const { t } = useT();
  const [env] = useState(() => macGuideEnvironment(navigator.userAgent));
  const [way, setWay] = useState<Way | null>(null);
  const [system, setSystem] = useState<MacGuideSystem>(env.system);
  const browser = env.browserName;
  const systems = [
    { value: 'other' as const, label: t('smartCube.mac.system.other') },
    { value: 'mac' as const, label: t('smartCube.mac.system.mac') },
  ];
  // This system's way first.
  if (env.system === 'mac') systems.reverse();

  return (
    <div data-ui="SmartCubeMacGuide" className="space-y-2">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('smartCube.mac.guide')}</p>
      <Segmented label={t('smartCube.mac.guide')} value={way} onChange={(next) => setWay(next === way ? null : next)} options={[
        { value: 'auto', label: t('smartCube.mac.guide.auto') },
        { value: 'app', label: t('smartCube.mac.guide.app') },
        { value: 'lookup', label: t('smartCube.mac.guide.lookup') },
      ]} />
      {way === 'auto' && (
        <div data-ui="SmartCubeMacGuide.auto" className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
          <p>{t('smartCube.mac.auto.intro', { browser })}</p>
          <ol className={STEPS}>
            <li className="space-y-1">
              <span>{t('smartCube.mac.step.paste')}</span>
              <CopyText text={flagsUrl(env.browser)} />
            </li>
            <li>{t('smartCube.mac.step.enable')}</li>
            <li>{t('smartCube.mac.step.restart', { browser })}</li>
            <li>{t('smartCube.mac.step.again')}</li>
          </ol>
        </div>
      )}
      {way === 'app' && (
        <p data-ui="SmartCubeMacGuide.app" className="text-xs text-zinc-600 dark:text-zinc-300">{t('smartCube.mac.app.text')}</p>
      )}
      {way === 'lookup' && (
        <div data-ui="SmartCubeMacGuide.lookup" className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
          <Segmented label={t('smartCube.mac.guide.system')} value={system} onChange={setSystem} options={systems} />
          <ol className={STEPS}>
            <li className="space-y-1">
              <span>{t('smartCube.mac.step.paste')}</span>
              <CopyText text={bluetoothInternalsUrl(env.browser)} />
            </li>
            {system === 'other' ? (
              <>
                <li>{t('smartCube.mac.step.scan')}</li>
                <li>{t('smartCube.mac.step.copyRow')}</li>
              </>
            ) : (
              <>
                <li>{t('smartCube.mac.step.inspect')}</li>
                <li className="space-y-1">
                  <span>{t('smartCube.mac.step.terminal')}</span>
                  <CopyText text={MAC_TERMINAL_COMMAND} />
                </li>
                <li>{t('smartCube.mac.step.copyMac')}</li>
              </>
            )}
          </ol>
        </div>
      )}
    </div>
  );
}
