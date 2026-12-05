'use client';

import { useState } from 'react';
import { useT } from '@/hooks/useT';
import { flagsUrl, macGuideEnvironment } from '@/lib/smart-cube/mac-guide';
import { CopyText, Segmented } from './ui';

type Way = 'auto' | 'app';

const STEPS = 'list-decimal space-y-1 pl-4 marker:text-zinc-400 dark:marker:text-zinc-500';

// The web's ways to a GAN cube's MAC address: let the browser read it (a
// flag) or copy it from the iOS app, closed until one is picked. The browser's
// own pages cannot be opened from a site, so the flag's address is copied.
// Rendered after mount (SmartCubePanel), so the user agent is known.
export function SmartCubeMacGuide() {
  const { t } = useT();
  const [env] = useState(() => macGuideEnvironment(navigator.userAgent));
  const [way, setWay] = useState<Way | null>(null);
  const browser = env.browserName;

  return (
    <div data-ui="SmartCubeMacGuide" className="space-y-2">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('smartCube.mac.guide')}</p>
      <Segmented label={t('smartCube.mac.guide')} value={way} onChange={(next) => setWay(next === way ? null : next)} options={[
        { value: 'auto', label: t('smartCube.mac.guide.auto') },
        { value: 'app', label: t('smartCube.mac.guide.app') },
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
          </ol>
        </div>
      )}
      {way === 'app' && (
        <p data-ui="SmartCubeMacGuide.app" className="text-xs text-zinc-600 dark:text-zinc-300">{t('smartCube.mac.app.text')}</p>
      )}
    </div>
  );
}
