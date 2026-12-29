'use client';

import { useState, useSyncExternalStore } from 'react';
import { appInfo } from '@/lib/app-info';
import { clearTrial, noTrialLines, subscribeTrial, trialLines } from '@/lib/smart-cube/cube-trial';
import { buttonClass, SettingRow, SettingsGroup } from './ui';

// The Android trial build's record of what happened with the smart cube
// (smart-cube/cube-trial.ts), under the smart cube settings, to be copied as
// text. Nothing sends it. Only the trial build has it, so its few words are
// English in every language and not in the messages.

let device = '';
void appInfo().then((info) => {
  if (info) device = `CFOP Trainer ${info.version} (${info.build}), ${info.model}, Android ${info.osVersion}`;
});
/** What the text starts with: the app, the phone and its web view. */
const heading = () => `${device}\n${navigator.userAgent}\ncommit ${process.env.NEXT_PUBLIC_APP_VERSION ?? 'unknown'}\n${new Date().toISOString()}`;

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Refused by the web view: the old way, from a field of its own.
    const field = document.createElement('textarea');
    field.value = text;
    (document.querySelector('dialog[open]') ?? document.body).append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    if (!done) throw new Error('not copied');
  }
}

export default function CubeTrialLog() {
  const [said, setSaid] = useState('');
  const lines = useSyncExternalStore(subscribeTrial, trialLines, noTrialLines);
  return (
    <SettingsGroup>
      <SettingRow label="Trial log" detail={`${lines.length} lines, kept in memory only`} stacked>
        <div data-ui="CubeTrialLog" className="space-y-item">
          <div className="flex gap-item">
            <button type="button" data-ui="CubeTrialLog.copy" className={buttonClass('primary')}
              onClick={() => void copy(`${heading()}\n\n${lines.join('\n')}\n`).then(() => setSaid(`Copied ${lines.length} lines`), () => setSaid('Could not copy: take a screenshot'))}>
              Copy log
            </button>
            <button type="button" className={buttonClass('secondary')} onClick={() => { clearTrial(); setSaid(''); }}>Clear</button>
            <span role="status" className="self-center text-note text-faint">{said}</span>
          </div>
          <pre translate="no" data-ui="CubeTrialLog.lines" className="max-h-64 select-text overflow-auto whitespace-pre-wrap break-all rounded-control bg-surface-inset p-item font-mono text-note text-body">
            {lines.length > 0 ? lines.join('\n') : 'Nothing yet: press Find cubes.'}
          </pre>
        </div>
      </SettingRow>
    </SettingsGroup>
  );
}
