'use client';

import { useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { flagsUrl, internalsUrl, macGuideEnvironment, type MacGuideWay } from '@/lib/smart-cube/mac-guide';
import { trackConnectStep } from '@/lib/smart-cube-store';
import { GuideBand } from './GuideBand';
import { AddressBarFigure, ControlCenterFigure, FlagFigure, InternalsFigure, RelaunchFigure, figureCube } from './MacGuideFigures';
import { CopyText, Segmented } from './ui';

/** One numbered step, its text and anything to copy under it. */
function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <span className="w-4 shrink-0 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">{n}.</span>
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </li>
  );
}

// The web's ways to a GAN cube's MAC address, folded into one band under the
// MAC step's field (GuideBand, as the drills' guides): the browser's
// Bluetooth page (Windows, Android, ChromeOS, Linux), Control Center on
// a Mac, the browser's flag to read it by itself, or the iOS app. Its first
// tab is the way that suits this system (mac-guide.ts). The browser's own
// pages cannot be opened from a site, so their addresses are copied.
// Rendered after mount (SmartCubePanel), so the user agent is known.
export function SmartCubeMacGuide({ name }: { name: string | null }) {
  const { t } = useT();
  const [env] = useState(() => macGuideEnvironment(navigator.userAgent));
  const [way, setWay] = useState<MacGuideWay>(env.ways[0]);
  const [open, setOpen] = useState(false);
  const browser = env.browserName;
  const cubeName = name ?? t('smartCube.device');
  const drawn = figureCube(name);
  const label: Record<MacGuideWay, MessageKey> = {
    internals: 'smartCube.mac.guide.browser',
    'mac-menu': 'smartCube.mac.guide.browser',
    flag: 'smartCube.mac.guide.auto',
    app: 'smartCube.mac.guide.app',
  };
  const choose = (next: MacGuideWay) => {
    setWay(next);
    if (open && next !== way) trackConnectStep({ step: 'mac_guide_opened', way: next });
  };

  return (
    <GuideBand ui="SmartCubeMacGuide" title={t('smartCube.mac.guide')} oneLine
      onOpenChange={(next) => {
        setOpen(next);
        if (next) trackConnectStep({ step: 'mac_guide_opened', way });
      }}>
      {/* The tabs are ways to the same MAC, any one of them, not steps in turn. */}
      <div data-ui="SmartCubeMacGuide.ways" className="space-y-1.5">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('smartCube.mac.guide.pick', { count: env.ways.length })}</p>
        <Segmented label={t('smartCube.mac.guide.pick', { count: env.ways.length })} value={way} onChange={choose}
          options={env.ways.map((value) => ({ value, label: t(label[value], { browser }) }))} />
      </div>
      {way === 'internals' && (
        <ol data-ui="SmartCubeMacGuide.internals" className="space-y-1.5">
          <Step n={1}>
            <p>{t('smartCube.mac.step.paste')}</p>
            <CopyText text={internalsUrl(env.browser)} />
            <AddressBarFigure url={internalsUrl(env.browser)} />
          </Step>
          <Step n={2}>
            <p>{t('smartCube.mac.scan.start')}</p>
            <InternalsFigure url={internalsUrl(env.browser)} mark="scan" cube={drawn} />
          </Step>
          <Step n={3}>
            <p>{t('smartCube.mac.scan.copy', { name: cubeName })}</p>
            <InternalsFigure url={internalsUrl(env.browser)} mark="copy" cube={drawn} />
          </Step>
        </ol>
      )}
      {/* On a Mac the browser's page shows a made-up address, but its Inspect
          connects the cube, which Control Center's Bluetooth then lists with
          its real address. */}
      {way === 'mac-menu' && (
        <ol data-ui="SmartCubeMacGuide.mac-menu" className="space-y-1.5">
          <Step n={1}>
            <p>{t('smartCube.mac.step.paste')}</p>
            <CopyText text={internalsUrl(env.browser)} />
            <p>{t('smartCube.mac.macos.inspect', { name: cubeName })}</p>
            <InternalsFigure url={internalsUrl(env.browser)} mark="inspect" cube={drawn} />
          </Step>
          <Step n={2}>
            <p>{t('smartCube.mac.macos.menu')}</p>
            <ControlCenterFigure cube={drawn} />
          </Step>
        </ol>
      )}
      {way === 'internals' && env.os === 'android' && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('smartCube.mac.scan.nrf')}</p>
      )}
      {way === 'flag' && (
        <div data-ui="SmartCubeMacGuide.flag" className="space-y-1.5">
          <p>{t('smartCube.mac.auto.intro', { browser })}</p>
          <ol className="space-y-1.5">
            <Step n={1}>
              <p>{t('smartCube.mac.step.paste')}</p>
              <CopyText text={flagsUrl(env.browser)} />
              <AddressBarFigure url={flagsUrl(env.browser)} />
            </Step>
            <Step n={2}>
              <p>{t('smartCube.mac.step.enable')}</p>
              <FlagFigure url={flagsUrl(env.browser)} />
            </Step>
            <Step n={3}>
              <p>{t('smartCube.mac.step.restart', { browser })}</p>
              <RelaunchFigure url={flagsUrl(env.browser)} />
            </Step>
          </ol>
        </div>
      )}
      {way === 'app' && <p data-ui="SmartCubeMacGuide.app">{t('smartCube.mac.app.text')}</p>}
    </GuideBand>
  );
}
