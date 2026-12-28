'use client';

import { useState, type ReactNode } from 'react';
import { HOME_GROUPS, type HomeEntry } from '@/data/home-entries';
import { PLL_IDS } from '@/types/pll';
import { AppModal } from '../AppModal';
import { DrillResultGuide, DrillUseGuide, USE_GUIDES } from '../drills/DrillGuide';
import { GuideBand } from '../GuideBand';
import { DialogRow } from '../HomeSettings';
import { LabelPickingBar } from '../LabelPickingBar';
import { HomeTile } from '../LandingPage';
import { ListTools } from '../ListTools';
import { PageIntro } from '../PageIntro';
import { PublicLinks } from '../PublicLinks';
import { buttonClass, CARD, GearIcon, LABEL, Panel, Segmented, SettingRow, SettingsGroup, StopwatchIcon, Switch } from '../ui';
import { LivePage, Still, Unfocused, useSay } from './frame';
import type { Say, Specimens } from './parts';
import { usePickingSample } from './picking';

const Said = ({ words }: { words: Say }) => useSay()(words);
const CONTENT: Say = ['ここに中身が入る。', 'What it holds goes here.'];
const Content = () => <div className={`${CARD} px-surface py-surface text-read`}><Said words={CONTENT} /></div>;
const TIMER: Say = ['タイマー', 'Timer'];

function SwitchRow() {
  const say = useSay();
  const [on, setOn] = useState(true);
  return <SettingRow icon={<StopwatchIcon />} label={say(['インスペクション', 'Inspection'])} info="solve.settings.inspection">{(id) => <Switch checked={on} onChange={setOn} labelledBy={id} />}</SettingRow>;
}
function ChoiceRow({ stacked = false, detail = false }: { stacked?: boolean; detail?: boolean }) {
  const say = useSay();
  const [value, setValue] = useState('8');
  return (
    <SettingRow label={say(['秒数', 'Seconds'])} stacked={stacked} detail={detail ? say(['始める前に見る時間', 'The time to look before starting']) : undefined}>
      <Segmented label="Seconds" value={value} options={['8', '12', '15'].map((v) => ({ value: v, label: v }))} onChange={setValue} />
    </SettingRow>
  );
}
/** Narrow, so its choice takes the line under the name. */
function RangesPanel() {
  const say = useSay();
  const [value, setValue] = useState('all');
  const options = [{ value: 'all', label: say(['すべて', 'All']) }, { value: '100', label: say(['直近 100 回', 'Latest 100']) }, { value: '12', label: say(['直近 12 回', 'Latest 12']) }];
  return (
    <Panel title={say(['段階', 'Stages'])} icon={<StopwatchIcon />} wrapAction action={<Segmented label="Range" value={value} options={options} onChange={setValue} />} className="w-full max-w-xs"><Content /></Panel>
  );
}
const OpenRow = () => <DialogRow icon={<GearIcon />} label="account.title" detail="you@example.com" onClick={() => {}} />;
const Rows = ({ children }: { children: ReactNode }) => <div className="w-full max-w-md"><SettingsGroup className="overflow-hidden">{children}</SettingsGroup></div>;

function DialogSample({ kind }: { kind: 'normal' | 'roomy' | 'wide' }) {
  const say = useSay();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass('secondary')}>{say(['開く', 'Open'])}</button>
      {open && (
        <AppModal title={say(['設定', 'Settings'])} wide={kind === 'wide'} roomy={kind === 'roomy'} onClose={() => setOpen(false)}>
          <div className="space-y-area">
            <SettingsGroup><SwitchRow /><ChoiceRow /></SettingsGroup>
            <div className="flex justify-end gap-item">
              <button type="button" onClick={() => setOpen(false)} className={buttonClass('plain')}>{say(['キャンセル', 'Cancel'])}</button>
              <button type="button" onClick={() => setOpen(false)} className={buttonClass('primary')}>{say(['保存', 'Save'])}</button>
            </div>
          </div>
        </AppModal>
      )}
    </>
  );
}

const ToolsSample = ({ view }: { view: string }) => <div className="w-full pt-item"><Still><ListTools practice="pll" total={PLL_IDS.length} picking={usePickingSample(view)} /></Still></div>;
// In a list the bar goes over the space above it (its own -mt-area); here that space is this padding.
const BarSample = ({ view }: { view: string }) => <Unfocused><div className="px-pair pt-area"><LabelPickingBar practice="pll" total={PLL_IDS.length} picking={usePickingSample(view, true)} /></div></Unfocused>;

const entries = HOME_GROUPS.flatMap((group) => group.entries) as readonly HomeEntry[];
const tile = (wide: boolean, art: string) => entries.find((entry) => (wide ? entry.wide : !entry.wide && entry.art === art))!;
const Tile = ({ wide = false, art = '' }: { wide?: boolean; art?: string }) => <div className={`grid ${wide ? 'w-full max-w-xl' : 'w-44'}`}><Still><HomeTile entry={tile(wide, art)} /></Still></div>;

export const SURFACES: Specimens<'surfaces', ReactNode> = {
  header: { list: <LivePage name="list" href="/pll" height={61} />, case: <LivePage name="case" href="/pll/T" height={61} />, timer: <LivePage name="timer" href="/solve/cfop" height={61} /> },
  panel: {
    normal: <Panel title={<Said words={TIMER} />} icon={<StopwatchIcon />} className="w-full max-w-md"><Content /></Panel>,
    info: <Panel title={<Said words={TIMER} />} icon={<StopwatchIcon />} info="solve.settings.inspection" className="w-full max-w-md"><Content /></Panel>,
    action: <Panel title={<Said words={TIMER} />} icon={<StopwatchIcon />} action={<button type="button" className={buttonClass('secondary')}><Said words={['追加', 'Add']} /></button>} className="w-full max-w-md"><Content /></Panel>,
    'wrap-action': <RangesPanel />,
    aside: <Panel title={<Said words={TIMER} />} icon={<StopwatchIcon />} aside={<span className={LABEL}>12 / 50</span>} className="w-full max-w-md"><Content /></Panel>,
  },
  card: {
    normal: <div className={`${CARD} w-full max-w-md p-surface text-read`}><Said words={CONTENT} /></div>,
    'in-panel': <Panel title={<Said words={TIMER} />} icon={<StopwatchIcon />} className="w-full max-w-md"><Content /></Panel>,
  },
  settings: {
    switch: <Rows><SwitchRow /></Rows>, segmented: <Rows><ChoiceRow /></Rows>, detail: <Rows><ChoiceRow detail /></Rows>, stacked: <Rows><ChoiceRow stacked detail /></Rows>, open: <Rows><OpenRow /></Rows>,
    group: <Rows><SwitchRow /><ChoiceRow /><OpenRow /></Rows>,
  },
  dialog: { normal: <DialogSample kind="normal" />, roomy: <DialogSample kind="roomy" />, wide: <DialogSample kind="wide" /> },
  menu: { normal: <ToolsSample view="all" />, narrowed: <ToolsSample view="learning" /> },
  'picking-bar': { learning: <BarSample view="learning" />, own: <BarSample view="own" />, long: <BarSample view="long" /> },
  'guide-band': {
    use: <div className="w-full max-w-2xl"><DrillUseGuide guide={USE_GUIDES.twoSideQuiz} /></div>,
    result: <div className="w-full max-w-2xl"><DrillResultGuide summary="drillGuide.auf.result.cube" rows={[['Pre-AUF', 'drillGuide.auf.preAuf'], ['Post-AUF', 'drillGuide.auf.postAuf'], ['Time', 'drillGuide.auf.time']]} /></div>,
    'one-line': <div className="w-full max-w-sm"><GuideBand ui="GuideBand" title="Mac" summary="Chrome" oneLine><p className="text-read"><Said words={CONTENT} /></p></GuideBand></div>,
  },
  tile: { solve: <Tile art="cross" />, algorithms: <Tile art="pll" />, wide: <Tile wide /> },
  intro: { normal: <div className="w-full"><PageIntro title="PLL" text="list.intro.pll" /></div> },
  footer: { normal: <Still><PublicLinks /></Still> },
};
