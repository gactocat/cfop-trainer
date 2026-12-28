'use client';

import type { ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { BatteryLevel } from '../BatteryLevel';
import { CaseLabelMarks, LabelMark, NoCases, SelectedMark } from '../CaseLabelMarks';
import { ColourUnderline, CrossColourMark, CubeColourMark, JoinedColours } from '../CubeColourMark';
import { HELP_BUBBLE, HelpBody, helpText } from '../HelpText';
import { InfoTip } from '../InfoTip';
import { BestTag, StageTag, ValueTag } from '../SolveEvaluation';
import { TimerBadge } from '../SolveRecords';
import { StatusLine } from '../SolveScreens';
import { ERROR_TEXT, FLOATING, GUIDE, LABEL, LinkChip, MarkChip, NOTICE_TEXT, STATUS_TAG } from '../ui';
import { Still, useSay } from './frame';
import type { Say, Specimens } from './parts';
import { usePickingSample } from './picking';
import { LABELS } from './sample';

const Said = ({ words }: { words: Say }) => useSay()(words);
const HOLD: Say = ['スペースキーを長押しして、離すと始まります。', 'Hold the space bar, then let go to start.'];
const mark = (id: string) => <LabelMark look={LABELS.find((label) => label.id === id)!} />;

function Bubble() {
  const { t } = useT();
  return <div className={`${FLOATING} ${HELP_BUBBLE} max-w-[22rem]`}><HelpBody text={helpText(t, 'list.pll')} /></div>;
}
const Empty = () => <NoCases picking={usePickingSample('empty')} />;

export const WORDS: Specimens<'words', ReactNode> = {
  heading: {
    list: <span className="text-read font-medium text-faint"><Said words={['エッジだけの入れ替え', 'Edges only']} /></span>,
    section: <span className="text-read font-semibold text-body"><Said words={['一覧', 'Lists']} /></span>,
    label: <span className={LABEL}><Said words={['試技', 'Attempts']} /></span>,
  },
  guide: {
    left: <p className={GUIDE}><Said words={HOLD} /></p>,
    empty: <p className={`w-full py-area text-center ${GUIDE}`}><Said words={['まだ記録がありません。', 'No times yet.']} /></p>,
    status: <StatusLine><Said words={HOLD} /></StatusLine>, 'no-cases': <div className="w-full"><Empty /></div>,
  },
  info: { closed: <InfoTip help="list.pll" />, open: <Bubble /> },
  message: {
    error: <p className={`text-read ${ERROR_TEXT}`}><Said words={['保存できませんでした。もう一度お試しください。', 'Could not save. Try again.']} /></p>,
    warning: <p className={`text-read ${NOTICE_TEXT}`}><Said words={['キューブが見つかりません。近くに置いてください。', 'No cube found. Bring it closer.']} /></p>,
  },
  chip: { link: <Still><LinkChip href="/oll/OLL-21">OLL 21</LinkChip></Still>, mark: <MarkChip>Stuck</MarkChip>, status: <span className={`${STATUS_TAG} bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200`}>Beta</span> },
  // A tag stands on its figure's corner, so each has one here.
  'value-tag': {
    best: <span className="relative inline-flex pr-group pt-item font-mono text-read">1.92<StageTag kind="best" index={0} /></span>, fast: <span className="relative inline-flex pr-group pt-item font-mono text-read">1.92<StageTag kind="fast" index={0} /></span>,
    slow: <span className="relative inline-flex pr-group pt-item font-mono text-read">4.92<StageTag kind="slow" index={0} /></span>,
    lg: <span style={{ paddingRight: 68 }} className="relative inline-flex pt-part text-hero font-semibold">18.30<BestTag size="lg" pop={false} /></span>, sm: <span style={{ paddingRight: 44 }} className="relative inline-flex pt-part text-lead font-semibold">19.12<ValueTag kind="best" size="sm" pop={false} /></span>,
  },
  'timer-badge': { hand: <TimerBadge record={{ timer: 'hand' }} />, cube: <TimerBadge record={{ timer: 'cube' }} /> },
  'label-mark': {
    learning: mark('learning'), learned: mark('learned'), fixed: mark('2look-pll'), own: mark('own'), selected: <SelectedMark className="text-faint" />, row: <CaseLabelMarks labels={LABELS} caseId="T" />,
  },
  'colour-mark': {
    cross: <CrossColourMark colour="white" className="size-4" />, colour: <CubeColourMark colour="green" className="size-4" />, joined: <JoinedColours colours={['red', 'green']} className="h-4 w-8" />,
    underline: <span className="relative inline-flex flex-col text-read font-medium">F2L 1<ColourUnderline colours={['red', 'green']} /></span>,
  },
  battery: { full: <BatteryLevel level={92} />, half: <BatteryLevel level={48} />, low: <BatteryLevel level={9} />, labelled: <BatteryLevel level={72} labelled /> },
};
