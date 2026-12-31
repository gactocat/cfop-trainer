import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// "手順" once in a list's description, as searchers say it.
export const ja: PageWords = {
  ogLocale: 'ja_JP',
  algorithms: (name) => `${name} アルゴリズム`,
  timer: (stage) => `${stage} タイマー`,
  fullSolve: 'ルービックキューブ タイマー',
  home: 'ルービックキューブの CFOP メソッドを無料で練習できます。F2L、OLL、PLL のすべてのアルゴリズム、ランダムなケースの練習、Cross、F2L、OLL、PLL に分けて計れるスピードキューブのタイマー。',
  list: {
    pll: 'PLL の 21 ケースすべてのアルゴリズム (手順) を 3D のキューブで確かめられます。ランダムな PLL で認識を練習し、タイマーやスマートキューブで計って、使うアルゴリズムに星を付けられます。',
    oll: 'OLL の 57 ケースのアルゴリズム (手順) と認識を練習できます。ランダムなケースをタイマーやスマートキューブで計り、各ケースを 3D のキューブで確かめられます。ブラウザで無料で使えます。',
    f2l: 'F2L の 41 ケースすべてのアルゴリズム (手順) を 3D のキューブで確かめられます。ランダムな F2L で認識を練習し、タイマーやスマートキューブで計って、使うアルゴリズムに星を付けられます。',
  },
  solve: {
    cfop: 'CFOP で 6 面をそろえるタイムを計る、無料のスピードキューブのタイマー。ランダムステートのスクランブル、インスペクション、ao5、ao12。スマートキューブを接続すると、タイムを Cross、F2L の各ペア、OLL、PLL に分けて計ります。',
    cross: 'ランダムステートのスクランブルから CFOP の Cross をタイマーで練習し、スクランブルごとの最短の Cross を確かめられます。',
    f2l: 'Cross ができた状態から F2L を練習できます。ランダムなスクランブルとタイマーで計り、スマートキューブを接続すると、ペアごとの時間を最短の手数と並べて見られます。',
    ll: 'ランダムなスクランブルから、OLL、PLL、最後の AUF までの最終層を、タイマーやスマートキューブで練習できます。',
  },
  case: (label, algorithm, more) => `${label}: ${algorithm}${more === 0 ? '' : ` ほか ${more} 個のアルゴリズム`}。タイマーやスマートキューブで、認識と手の動きを練習できます。`,
  privacy: { title: MESSAGES.ja['privacy.title'], description: 'CFOP Trainer が端末とアカウントに保存するもの、計測するもの、その削除のしかた。' },
  support: { title: MESSAGES.ja['support.title'], description: 'CFOP Trainer についての質問、不具合、要望と、開発者への問い合わせのしかた。' },
  deleteAccount: { title: MESSAGES.ja['support.delete.title'], description: 'CFOP Trainer のアカウントをアプリや Web サイトから削除する手順と、削除されるもの、残るものとその期間。' },
  records: (solve) => `${solve} の${MESSAGES.ja['solve.records.title']}`,
  ownData: 'CFOP メソッドのスピードキューブの練習: F2L、OLL、PLL のアルゴリズム、ランダムなケース、タイマー。',
};
