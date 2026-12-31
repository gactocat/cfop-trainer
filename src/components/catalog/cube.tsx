'use client';

import { useState, type ReactNode } from 'react';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { invertAlg } from '@/lib/invert-alg';
import type { MarkedMoves } from '@/lib/smart-cube/slice-moves';
import type { OLLId } from '@/types/oll';
import { PLL_IDS, type PllId } from '@/types/pll';
import { AlgorithmRow } from '../AlgorithmRow';
import { CaseCard } from '../CaseCard';
import { CaseNeighbours } from '../CaseNeighbours';
import { Tokens } from '../CubeSteps';
import { F2L3DPlayer } from '../F2L3DPlayer';
import { OLLLLView } from '../OLLLLView';
import { PllLLView } from '../PllLLView';
import { RecordNeighbours } from '../RecordNeighbours';
import { ScrambleHead, ScrambleMoves, ScramblePanel } from '../SolveScreens';
import { CARD, GUIDE } from '../ui';
import { VirtualCube } from '../VirtualCube';
import { LiveCube, Still, useSay } from './frame';
import type { Specimens } from './parts';
import { LABELS, LONG_ALGORITHM, PLAIN_ALGORITHM, SCRAMBLE, STARRED_ALGORITHM, T_PERM } from './sample';

const F2L = getF2LDefinition('F2L-1')!;
const FlatF2L = ({ className = 'size-36' }: { className?: string }) => <F2L3DPlayer algorithm={F2L.primaryAlg} setupAlg={F2L.setupAlg} flat className={className} />;
const pll = (id: PllId, size: number) => <PllLLView pllId={id} auf="U0" size={size} />;

const Live = ({ practice }: { practice: 'f2l' | 'oll' | 'pll' | null }) => {
  const setup = practice === null ? SCRAMBLE : practice === 'f2l' ? F2L.setupAlg : invertAlg(practice === 'pll' ? T_PERM : "R U2 R' U' R U R' U' R U' R'");
  return <LiveCube name={practice ?? 'full'}><VirtualCube practice={practice} holding="yellow-blue" setupAlg={setup} hiddenRows={false} className="h-full w-full" /></LiveCube>;
};

function Card({ times = false, choosing = false, picked: first = false }: { times?: boolean; choosing?: boolean; picked?: boolean }) {
  const [picked, setPicked] = useState(first);
  const card = (
    <CaseCard ui="PllGrid.case" caseId="T" name="T Perm" href="/pll/T" labels={times ? LABELS : null} choosing={choosing} picked={picked} onToggle={() => setPicked(!picked)}
      figure={pll('T', 144)} best={times ? 1.58 : null} ao5={times ? 1.69 : null} />
  );
  return <ul className="w-44">{choosing ? card : <Still>{card}</Still>}</ul>;
}

const SCRAMBLE_TOKENS = SCRAMBLE.split(' ');
// R U' R' F with the U' made as U U U, and a U U' that came to nothing before the F.
const SLIPPED = ['R', "U'", "R'", 'F'];
const SLIPS: MarkedMoves = { slips: [null, ['U', 'U', 'U'], null, null], dropped: [[], [], [], ['U', "U'"], []] };
const Moves = ({ children }: { children: ReactNode }) => <p translate="no" className="font-mono text-lead leading-6 break-words">{children}</p>;

function Scramble({ kind }: { kind: 'ready' | 'following' | 'loading' | 'failed' }) {
  const say = useSay();
  const scramble = kind === 'loading' || kind === 'failed' ? null : SCRAMBLE;
  const status = kind === 'following' ? say(['印の手から続けて回してください。', 'Carry on from the marked move.']) : kind === 'ready' ? say(['スクランブルどおりに回してください。', 'Turn the cube as the scramble says.']) : undefined;
  return <div className="w-full max-w-xl"><ScrambleHead scramble={scramble} failed={kind === 'failed'} tokens={scramble ? SCRAMBLE_TOKENS : []} done={kind === 'following' ? 7 : null} status={status} /></div>;
}

function Row({ record, playing = false }: { record: typeof STARRED_ALGORITHM; playing?: boolean }) {
  const [on, setOn] = useState(playing);
  const [starred, setStarred] = useState(record.isStarred);
  const say = useSay();
  return (
    <ul className={`${CARD} w-full max-w-2xl p-surface`}>
      <AlgorithmRow record={{ ...record, isStarred: starred }} practice="pll" playing={on} progress={on ? { step: 4, last: 14 } : null} onPlay={() => setOn(!on)} onSetStar={() => setStarred(!starred)} onRemove={() => {}}
        editForm={(_, done) => <button type="button" onClick={done} className={GUIDE}>{say(['ここに編集の欄が開く。', 'The form opens here.'])}</button>} />
    </ul>
  );
}

const EVERY_PLL: ReadonlySet<string> = new Set(PLL_IDS);
const record = (time: string, when: string) => ({ href: '/solve/cfop/records', time, when });

export const CUBE: Specimens<'cube', ReactNode> = {
  figure: { pll: pll('T', 144), oll: <OLLLLView ollId={'OLL-21' as OLLId} auf="U0" size={144} />, f2l: <FlatF2L />, small: <span className="flex items-center gap-part">{pll('T', 40)}<FlatF2L className="size-10" /></span> },
  cube: { full: <Live practice={null} />, f2l: <Live practice="f2l" />, oll: <Live practice="oll" />, pll: <Live practice="pll" /> },
  'case-card': { normal: <Card />, times: <Card times />, unpicked: <Card choosing />, picked: <Card choosing picked /> },
  moves: {
    plain: <div className="w-full"><ScrambleMoves tokens={SCRAMBLE_TOKENS} /></div>, playing: <Moves><Tokens tokens={T_PERM.split(' ')} done={5} /></Moves>, undo: <Moves><Tokens tokens={T_PERM.split(' ')} done={5} undo="F'" /></Moves>, slip: <Moves><Tokens tokens={SLIPPED} done={null} slips={SLIPS} /></Moves>,
  },
  scramble: {
    ready: <Scramble kind="ready" />, following: <Scramble kind="following" />, loading: <Scramble kind="loading" />, failed: <Scramble kind="failed" />, result: <div className="w-full max-w-xl"><ScramblePanel scramble={SCRAMBLE} /></div>,
  },
  'algorithm-row': { starred: <Row record={STARRED_ALGORITHM} />, plain: <Row record={PLAIN_ALGORITHM} />, playing: <Row record={STARRED_ALGORITHM} playing />, long: <Row record={LONG_ALGORITHM} /> },
  neighbours: {
    case: <div className="w-full max-w-xl"><Still><CaseNeighbours practice="pll" caseId="T" selected={EVERY_PLL} figure={(id, px) => pll(id as PllId, px)} /></Still></div>,
    record: <div className="w-full max-w-xl"><Still><RecordNeighbours older={record('19.84 s', '1/14 21:05')} newer={record('18.30 s', '1/15 10:30')} /></Still></div>,
    'record-end': <div className="w-full max-w-xl"><Still><RecordNeighbours older={record('19.84 s', '1/14 21:05')} newer={null} /></Still></div>,
  },
};
