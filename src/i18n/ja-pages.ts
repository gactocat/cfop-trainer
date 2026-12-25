import { getF2LDefinition } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { getPllDefinition } from '@/data/pll-definitions';
import { MESSAGES } from '@/i18n/messages';
import type { SolveMode } from '@/lib/solve/solve-modes';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// The Japanese pages under /ja (app/ja/, lib/locale-path.ts): their titles
// and descriptions for search results. The algorithm and timer pages' titles follow the
// English pattern (lib/page-metadata.ts); the others read "X | CFOP Trainer";
// "ルービックキューブ" is allowed in titles and descriptions only (the
// UI never names the cube), and "手順" once in a list's description.

const ja = MESSAGES.ja;

export const JA_HOME_DESCRIPTION = 'ルービックキューブの CFOP メソッドを無料で練習できます。F2L、OLL、PLL のすべてのアルゴリズム、ランダムなケースの練習、Cross、F2L、OLL、PLL に分けて計れるスピードキューブのタイマー。';

export const JA_LIST_PAGE: Record<Practice, { description: string }> = {
  pll: {
    description: 'PLL の 21 ケースすべてのアルゴリズム (手順) を 3D のキューブで確かめられます。ランダムな PLL で認識を練習し、タイマーやスマートキューブで計って、使うアルゴリズムに星を付けられます。',
  },
  oll: {
    description: 'OLL の 57 ケースのアルゴリズム (手順) と認識を練習できます。ランダムなケースをタイマーやスマートキューブで計り、各ケースを 3D のキューブで確かめられます。ブラウザで無料で使えます。',
  },
  f2l: {
    description: 'F2L の 41 ケースすべてのアルゴリズム (手順) を 3D のキューブで確かめられます。ランダムな F2L で認識を練習し、タイマーやスマートキューブで計って、使うアルゴリズムに星を付けられます。',
  },
};

export const JA_SOLVE_PAGE: Record<SolveMode, { description: string }> = {
  cfop: {
    description: 'CFOP のフルソルブを計る、無料のスピードキューブのタイマー。ランダムステートのスクランブル、インスペクション、ao5、ao12。スマートキューブを接続すると、ソルブを Cross、F2L の各ペア、OLL、PLL に分けて計ります。',
  },
  cross: {
    description: 'ランダムステートのスクランブルから CFOP の Cross をタイマーで練習し、スクランブルごとの最短の Cross を確かめられます。',
  },
  f2l: {
    description: 'Cross ができた状態から F2L を練習できます。ランダムなスクランブルとタイマーで計り、スマートキューブを接続すると、ペアごとの時間を最短の手数と並べて見られます。',
  },
  ll: {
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
