import { getF2LDefinition } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { getPllDefinition, getPllPermutation } from '@/data/pll-definitions';
import { MESSAGES } from '@/i18n/messages';
import { apply as applyAlg, solved, type Vec } from '@/lib/flat-cube';
import type { SolveMode } from '@/lib/solve/solve-modes';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// The Japanese pages under /ja (app/ja/, lib/locale-path.ts): their titles
// and descriptions for search results, and a case's few words of its own on
// its page, Japanese only (the case pages are otherwise mostly notation, the
// same in every language). Titles read "X | CFOP Trainer", as the English;
// "ルービックキューブ" is allowed in these titles and descriptions only (the
// UI never names the cube), and "手順" once in a list's description.

const ja = MESSAGES.ja;

export const JA_HOME_DESCRIPTION = 'ルービックキューブの CFOP メソッドを無料で練習できます。F2L、OLL、PLL のすべてのアルゴリズム、ランダムなケースの練習、Cross、F2L、OLL、PLL に分けて計れるスピードキューブのタイマー。';

export const JA_LIST_PAGE: Record<Practice, { title: string; description: string }> = {
  pll: {
    title: 'PLL 練習とアルゴリズム一覧',
    description: 'PLL の 21 ケースすべてのアルゴリズム (手順) を 3D のキューブで確かめられます。ランダムな PLL で認識を練習し、タイマーやスマートキューブで計って、使うアルゴリズムに星を付けられます。',
  },
  oll: {
    title: 'OLL 練習とアルゴリズム一覧',
    description: 'OLL の 57 ケースのアルゴリズム (手順) と認識を練習できます。ランダムなケースをタイマーやスマートキューブで計り、各ケースを 3D のキューブで確かめられます。ブラウザで無料で使えます。',
  },
  f2l: {
    title: 'F2L 練習とアルゴリズム一覧',
    description: 'F2L の 41 ケースすべてのアルゴリズム (手順) を 3D のキューブで確かめられます。ランダムな F2L で認識を練習し、タイマーやスマートキューブで計って、使うアルゴリズムに星を付けられます。',
  },
};

export const JA_SOLVE_PAGE: Record<SolveMode, { title: string; description: string }> = {
  cfop: {
    title: 'ルービックキューブ タイマー',
    description: 'CFOP のフルソルブを計る、無料のスピードキューブのタイマー。ランダムステートのスクランブル、インスペクション、ao5、ao12。スマートキューブを接続すると、ソルブを Cross、F2L の各ペア、OLL、PLL に分けて計ります。',
  },
  cross: {
    title: ja['solve.heading.cross'],
    description: 'ランダムステートのスクランブルから CFOP の Cross をタイマーで練習し、スクランブルごとの最短の Cross を確かめられます。',
  },
  f2l: {
    title: ja['solve.heading.f2l'],
    description: 'Cross ができた状態から F2L を練習できます。ランダムなスクランブルとタイマーで計り、スマートキューブを接続すると、ペアごとの時間を最短の手数と並べて見られます。',
  },
  ll: {
    title: ja['solve.heading.ll'],
    description: 'ランダムなスクランブルから、OLL、PLL、最後の AUF までの最終層を、タイマーやスマートキューブで練習できます。',
  },
};

/** A page of someone's own data under /ja (a solve's records), not listed. */
export const JA_PRIVATE_DESCRIPTION = 'CFOP メソッドのスピードキューブの練習: F2L、OLL、PLL のアルゴリズム、ランダムなケース、ソルブのタイマー。';

export const JA_PUBLIC_PAGE = {
  privacy: {
    title: ja['privacy.title'],
    description: 'CFOP Trainer が端末とアカウントに保存するもの、計測するもの、その削除のしかた。',
  },
  support: {
    title: ja['support.title'],
    description: 'CFOP Trainer についての質問、不具合、要望と、開発者への問い合わせのしかた。',
  },
} as const;

/** A case's name as the app's Japanese screens call it: "T Perm", "OLL 23", "F2L 20". */
export function jaCaseName(practice: Practice, caseId: string): string | null {
  if (practice === 'pll') return getPllDefinition(caseId as PllId)?.name ?? null;
  if (practice === 'oll') return getOLLDefinition(caseId as OLLId)?.name ?? null;
  const def = getF2LDefinition(caseId as F2LId);
  return def ? ja['common.f2lCase'].replace('{number}', String(def.number)) : null;
}

/** An OLL's or F2L case's group as the app's Japanese lists head it: "クロス / OCLL". */
export function jaCaseGroup(practice: 'oll' | 'f2l', caseId: string): string | null {
  if (practice === 'oll') {
    const def = getOLLDefinition(caseId as OLLId);
    return def ? ja[`oll.category.${def.category}`] : null;
  }
  const def = getF2LDefinition(caseId as F2LId);
  return def ? ja[`f2l.category.${def.category}`] : null;
}

/** The lengths of a permutation's cycles, fixed pieces left out. */
function cycles(at: number[]): number[] {
  const seen = new Set<number>();
  const lengths: number[] = [];
  at.forEach((_, start) => {
    let length = 0;
    for (let i = start; !seen.has(i); i = at[i]) { seen.add(i); length += 1; }
    if (length > 1) lengths.push(length);
  });
  return lengths;
}

/** "コーナー 2 つ", "エッジ 2 組", "エッジ 3 つ"; null for pieces left in place. */
function pieces(word: string, lengths: number[]): string | null {
  if (lengths.length === 0) return null;
  return lengths.length > 1 ? `${word} ${lengths.length} 組` : `${word} ${lengths[0]} つ`;
}

/** What a PLL does: "コーナー 2 つとエッジ 2 つを入れ替える". */
function pllMove(id: PllId): string {
  const { cornerAt, edgeAt } = getPllPermutation(id);
  const corner = cycles(cornerAt);
  const edge = cycles(edgeAt);
  const parts = [pieces('コーナー', corner), pieces('エッジ', edge)].filter(Boolean).join('と');
  const turns = [...corner, ...edge].every((length) => length === 3);
  return `${parts}を${turns ? '回す' : '入れ替える'}`;
}

// The case as its flat drawing reads it (lib/flat-cube.ts): the stickers
// after its setup from a solved cube, in the same order as solved().
const UP: Vec = [0, 1, 0];
const same = (a: Vec, b: Vec) => a.every((v, i) => v === b[i]);
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const negate = (v: Vec): Vec => [-v[0], -v[1], -v[2]];

/** What an OLL starts from and what it orients: "上の面に十字ができた状態から、コーナー 2 つの向きをそろえる". */
function ollMove(setup: string): string {
  const top = applyAlg(solved(), setup).filter((st) => same(st.normal, UP));
  const oriented = (corner: boolean) => top.filter((st) => (st.pos[0] !== 0 && st.pos[2] !== 0) === corner && !(st.pos[0] === 0 && st.pos[2] === 0) && st.face === 'U');
  const edges = oriented(false);
  const corners = 4 - oriented(true).length;
  const cornerPart = corners > 0 ? `コーナー ${corners} つ` : '';
  if (edges.length === 4) return `上の面に十字ができた状態から、${cornerPart}の向きをそろえる`;
  const edgePart = edges.length === 0 ? 'エッジ 4 つ' : '残りのエッジ 2 つ';
  const what = [edgePart, cornerPart].filter(Boolean).join('と');
  const state = edges.length === 0 ? '上の面のエッジが 1 つも向いていない'
    : edges[0].pos[0] * edges[1].pos[0] + edges[0].pos[2] * edges[1].pos[2] === -1 ? '上の面のエッジが一列に 2 つ向いた' : '上の面のエッジが L 字に 2 つ向いた';
  return `${state}状態から、${what}の向きをそろえる`;
}

/** Where an F2L case's pair is, from its setup (the front-right slot): "コーナー (白が横向き) とエッジが上の段で離れている状態から、". */
function f2lState(setup: string, category: string): string {
  const home = solved();
  const after = applyAlg(home, setup);
  const at = (pos: Vec, face: string) => after[home.findIndex((st) => same(st.pos, pos) && st.face === face)];
  // The cube's down and front, from its centres (an r or M in the setup moves them).
  const down = at([0, -1, 0], 'D').normal;
  const front = at([0, 0, 1], 'F').normal;
  const white = at([1, -1, 1], 'D');
  const edge = at([1, 0, 1], 'F');
  const cornerUp = dot(white.pos, down) === -1;
  const edgeUp = dot(edge.pos, down) === -1;
  const whiteFacing = same(white.normal, negate(down)) ? '上' : same(white.normal, down) ? '下' : '横';
  if (cornerUp && edgeUp) {
    const how = category === 'connected' ? 'つながって' : category === 'easy' ? 'すぐ組にできる形で並んで' : '離れて';
    return `コーナー (白が${whiteFacing}向き) とエッジが上の段で${how}いる状態から、`;
  }
  const edgeRight = same(edge.normal, front);
  if (cornerUp) return `エッジがスロットに${edgeRight ? '正しい向き' : '逆向き'}で入り、コーナーが上の段 (白が${whiteFacing}向き) にある状態から、`;
  if (edgeUp) return `コーナーがスロットに${whiteFacing === '下' ? '正しい向きで入り' : '入って白が横を向き'}、エッジが上の段にある状態から、`;
  const wrong = whiteFacing === '下' ? 'エッジが逆向き' : edgeRight ? 'コーナーの白が横向き' : 'コーナーの白が横向きで、エッジも逆向き';
  return `コーナーとエッジがどちらもスロットに入っているが、${wrong}の状態から、`;
}

/** A case in one sentence: where it starts and what it does, with no subject (its panel is titled with its name). */
export function jaCaseLead(practice: Practice, caseId: string): string | null {
  if (practice === 'pll') return getPllDefinition(caseId as PllId) ? `${pllMove(caseId as PllId)} PLL です。` : null;
  if (practice === 'oll') {
    const def = getOLLDefinition(caseId as OLLId);
    return def ? `${ollMove(def.setupAlg)} OLL です。` : null;
  }
  const def = getF2LDefinition(caseId as F2LId);
  if (!def) return null;
  const state = f2lState(def.setupAlg, def.category);
  return `${state}${state.startsWith('コーナーとエッジがどちらも') ? '2 つを正しく入れ直す' : '2 つを組にしてスロットに入れる'} F2L のケースです。`;
}

/**
 * A case's own words on its Japanese page: one sentence on what it is
 * (jaCaseLead), a count kept on one line with its counter ("2 つ").
 */
export function jaCaseSummary(practice: Practice, caseId: string): string | null {
  return jaCaseLead(practice, caseId)?.replace(/(\d) (つ|組)/g, '$1\u00a0$2') ?? null;
}
