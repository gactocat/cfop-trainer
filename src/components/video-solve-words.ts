import type { ReadStage } from '@/lib/video-reader/reader-client';
import type { ReadProblem } from '@/lib/video-reader/read-error';

// The words of the video's screens. Beside them and not in messages.ts,
// which every page of the website loads: they are only in an app built with
// the reader's networks (docs/video-solve.md). A line break in a body is
// where it reads best on a phone.

interface Said { title: string; body: string }
interface Words {
  title: string; body: string; pick: string; tips: readonly string[];
  receiving: Said; reading: Record<ReadStage, string>; stay: string; cancel: string;
  problems: Record<ReadProblem, Said>; cancelled: Said; unreadable: Said;
  found: (count: number) => string; none: Said; nth: (n: number) => string; range: (from: string, to: string) => string; seconds: (s: string) => string;
  unconfirmed: string; add: string; other: string; list: string; read: string;
  rangeRow: string; edit: string; close: string; from: string; to: string; setFrom: string; setTo: string; readRange: string; at: string;
  notHere: string; fault: string;
  side: string; scramble: string; scrambleHint: string; badScramble: string; joined: string; unclear: string; notJoined: string;
  result: string; copy: string; copied: string; noLink: string; times: (duration: string) => string; steps: Record<'total' | 'open' | 'waited' | 'faces' | 'poses' | 'colours' | 'search' | 'frame' | 'frames' | 'memory', string>;
}

const ja: Words = {
  title: '動画からソルブを読む', body: '何回分でも、1 本の動画から読めます。\n動画はこの端末の外に送りません。', pick: '動画を選ぶ',
  tips: ['そろったところまで映っている', 'キューブが大きく、手のかげになっていない'],
  receiving: { title: '動画を受け取っています', body: 'iCloud にある動画は、少し時間がかかります。' },
  reading: { frames: 'キューブを読んでいます', search: '手順を探しています' }, stay: 'この画面を開いたままお待ちください。', cancel: 'キャンセル',
  problems: {
    'no-cube': { title: 'キューブが見つかりませんでした', body: 'キューブが大きくはっきり映っている\n動画を選んでください。' },
    'not-solved': { title: 'そろったところがありません', body: 'そろったところまで映っている\n動画を選んでください。' },
    'too-short': { title: '動画が短すぎます', body: '3 秒以上の動画を選んでください。' },
    'no-turns': { title: '回した手が見つかりませんでした', body: 'スクランブルした状態から映っている\n動画を選んでください。' },
  },
  cancelled: { title: '読み取りをやめました', body: 'もう一度、動画を選べます。' },
  unreadable: { title: '動画を読めませんでした', body: 'もう一度試すか、\n別の動画を選んでください。' },
  found: (count) => `${count} 回のソルブ`, none: { title: 'ソルブが見つかりませんでした', body: '始まりと終わりを決めると、\nその間を読みます。' },
  nth: (n) => `${n} 回目`, range: (from, to) => `${from}〜${to} 秒`, seconds: (s) => `${s} 秒`,
  unconfirmed: '未確認', add: 'ソルブを足す', other: '別の動画', list: '一覧', read: '読む',
  rangeRow: '始まりと終わり', edit: '直す', close: '閉じる', from: '始まり', to: '終わり', setFrom: 'ここを始まりに', setTo: 'ここを終わりに', readRange: 'この間を読む', at: '動画の位置',
  notHere: 'この間では、そろうまでを読めませんでした。', fault: '途中で問題が起きました。もう一度試してください。',
  side: 'カメラ側の面', scramble: 'スクランブル', scrambleHint: '白が上、緑が手前', badScramble: 'この書き方は読めません。',
  joined: 'スクランブルからつながりました。', unclear: 'つながりましたが、はっきりとは読めませんでした。', notJoined: 'このスクランブルからはつながりませんでした。',
  result: '動画から読んだソルブ', copy: 'リンクをコピー', copied: 'コピーしました', noLink: 'このソルブはリンクにできません。', times: (duration) => `${duration} 秒の動画にかかった時間`,
  steps: { total: '合計', open: '準備', waited: 'コマ待ち', faces: '面を探す', poses: '向き', colours: '色', search: '手順の探索', frame: '1 コマ', frames: 'コマ数', memory: 'メモリ' },
};

const en: Words = {
  title: 'Read solves from a video', body: 'One video can have many solves.\nIt never leaves this device.', pick: 'Choose a video',
  tips: ['Shows the cube until it is solved', 'The cube is large and not behind the hands'],
  receiving: { title: 'Getting the video', body: 'A video in iCloud takes a little longer.' },
  reading: { frames: 'Reading the cube', search: 'Finding the moves' }, stay: 'Keep this screen open.', cancel: 'Cancel',
  problems: {
    'no-cube': { title: 'No cube found', body: 'Choose a video that shows\nthe cube large and clear.' },
    'not-solved': { title: 'The cube is never solved', body: 'Choose a video that shows\nthe cube until it is solved.' },
    'too-short': { title: 'The video is too short', body: 'Choose one of 3 seconds or more.' },
    'no-turns': { title: 'No moves found', body: 'Choose a video that shows\nthe cube scrambled at first.' },
  },
  cancelled: { title: 'Stopped', body: 'You can choose a video again.' },
  unreadable: { title: 'The video could not be read', body: 'Try again, or choose another one.' },
  found: (count) => (count === 1 ? '1 solve' : `${count} solves`), none: { title: 'No solve found', body: 'Set a start and an end\nto read what is between them.' },
  nth: (n) => `Solve ${n}`, range: (from, to) => `${from}–${to} s`, seconds: (s) => `${s} s`,
  unconfirmed: 'Unconfirmed', add: 'Add a solve', other: 'Another video', list: 'All solves', read: 'Read',
  rangeRow: 'Start and end', edit: 'Change', close: 'Close', from: 'Start', to: 'End', setFrom: 'Start here', setTo: 'End here', readRange: 'Read this part', at: 'Place in the video',
  notHere: 'No solve up to a solved cube could be read here.', fault: 'Something went wrong. Try again.',
  side: 'Side to the camera', scramble: 'Scramble', scrambleHint: 'White on top, green in front', badScramble: 'This cannot be read as a scramble.',
  joined: 'The moves lead from the scramble.', unclear: 'The moves lead from the scramble, but were not read clearly.', notJoined: 'The moves do not lead from this scramble.',
  result: 'Solve read from the video', copy: 'Copy link', copied: 'Copied', noLink: 'This solve cannot be made a link.', times: (duration) => `Time taken for ${duration} s of video`,
  steps: { total: 'Total', open: 'Setup', waited: 'Waiting', faces: 'Faces', poses: 'Poses', colours: 'Colours', search: 'Search', frame: 'A frame', frames: 'Frames', memory: 'Memory' },
};

export const videoSolveWords = (locale: string): Words => (locale === 'ja' ? ja : en);
export type VideoSolveWords = Words;
