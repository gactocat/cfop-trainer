// The component catalog's list (/components, docs/dev-mode.md): each shared
// part's names, what it is for, its variants and where it is. Data alone, so
// scripts/verify-catalog.mts reads it in Node; what is drawn for each variant
// is in basics.tsx, controls.tsx, surfaces.tsx, words.tsx, cube.tsx and
// records.tsx, typed by this list (a variant without a specimen is a type
// error). Read by developers only and kept out of the app's words, which every
// visitor fetches: Japanese, and English in every other language.

/** Japanese, English. */
export type Say = readonly [ja: string, en: string];

export type GroupId = 'basics' | 'controls' | 'surfaces' | 'words' | 'cube' | 'records';

export const GROUPS: Record<GroupId, Say> = {
  basics: ['基礎', 'Basics'],
  controls: ['操作', 'Controls'],
  surfaces: ['入れ物', 'Surfaces'],
  words: ['文字', 'Words'],
  cube: ['キューブ', 'Cube'],
  records: ['記録と結果', 'Records and results'],
};

/** The screens a part's "where" leads to. */
export const SCREENS = {
  home: { name: ['トップ', 'Top page'], href: '/' },
  pll: { name: ['PLL の一覧', 'PLL list'], href: '/pll' },
  oll: { name: ['OLL の一覧', 'OLL list'], href: '/oll' },
  f2l: { name: ['F2L の一覧', 'F2L list'], href: '/f2l' },
  case: { name: ['ケースのページ', 'Case page'], href: '/pll/T' },
  random: { name: ['ランダム練習', 'Random practice'], href: '/pll/random' },
  solve: { name: ['Full Solve', 'Full Solve'], href: '/solve/cfop' },
  cross: { name: ['Cross', 'Cross'], href: '/solve/cross' },
  records: { name: ['記録', 'Records'], href: '/solve/cfop/records' },
  stats: { name: ['統計', 'Stats'], href: '/stats' },
  account: { name: ['アカウント', 'Account'], href: '/account' },
  contact: { name: ['お問い合わせ', 'Contact'], href: '/contact' },
  support: { name: ['サポート', 'Support'], href: '/support' },
  console: { name: ['管理画面', 'Admin console'], href: '/console' },
  helpTexts: { name: ['説明一覧', 'Help texts'], href: '/help-texts' },
  auf: { name: ['AUF ドリル', 'AUF drill'], href: '/drills/auf' },
  reps: { name: ['繰り返しドリル', 'Repeat drill'], href: '/drills/alg-repeat' },
  slots: { name: ['スロットのドリル', 'Slots drill'], href: '/drills/f2l-slots' },
} as const satisfies Record<string, { name: Say; href: string }>;
export type ScreenId = keyof typeof SCREENS;

export interface CatalogPart {
  group: GroupId;
  name: Say;
  /** The exports it shows (components, or the functions and class names they are made with). The first is what it is called in the source. */
  code: readonly string[];
  /** Its `data-ui` marks. */
  ui?: readonly string[];
  /** Where the first of `code` is. */
  file: string;
  /** What it is for, and when to use it rather than its neighbour. */
  use: Say;
  /** The rule it follows (AGENTS.md, docs/). */
  rule?: Say;
  where: readonly ScreenId[];
  /** Each variant's or state's name in Japanese, by its name in English (and in the source, where it has one). */
  variants: Readonly<Record<string, string>>;
  /** Drawn as wide as the page: every variant, or these. */
  wide?: true | readonly string[];
  /** Wide ones two in a row where there is room. */
  pairs?: true;
}

const UI = 'src/components/ui.tsx';

export const PARTS = {
  // --- Basics
  'text-colour': {
    group: 'basics', name: ['文字の色', 'Text colour'],
    code: [
      'text-body', 'text-secondary', 'text-faint',
      'GOOD_TEXT', 'DONE_TEXT', 'ERROR_TEXT', 'SLIP_TEXT',
      'NOTICE_TEXT',
    ], file: UI,
    use: ['文字に付ける色と、その意味。', 'The colours of words and what each means.'],
    rule: ['灰色は 3 つ。迷ったら順に: 1. 読む文か → 補助。2. 見に来た物か、押す物か → 本文。3. どちらでもない → 控えめ。（押せない・まだ来ていないなどの状態は別。）ほかの色は意味があるときだけ、1 色に 1 つの意味: 緑・アンバー・赤の 3 つ。例外は 3 つ: 計測中のタイマーの数字（赤はまだ、緑は準備完了）、お気に入りの星、ボタンとリンクの緑（塗りや下線で見分ける）。', 'Three greys. In doubt, ask in order: 1. A sentence to read? Secondary. 2. What you came to see, or press? Body. 3. Neither? Faint. (A state, such as disabled or not reached yet, apart.) Other colours only where they mean something, one meaning each: green, amber and red. Three exceptions: the timer’s digits while timing (red not yet, green ready), the favourite star, and the green of buttons and links (told apart by their fill or underline).'],
    where: ['solve', 'records', 'stats'],
    variants: {
      body: '本文: 画面の主役（見出し・ケース名・タイム・手順・ボタンの文字）', secondary: '補助: 読む文（説明・注記・確認の文・案内文）', faint: '控えめ: 主役に添える物（日付・件数・単位・分類の見出し・アイコン・主役のそばの小さい数字と手順）',
      good: '緑: 良い・できた（Best・Fast・正解・完了）',
      notice: 'アンバー: 気に留めてほしいこと。間違いではない（警告・ヒント・Slow・前より悪い値・アルゴリズムにない手）',
      error: '赤: 間違い・失敗・削除（エラー・不正解・無駄な手・削除のボタン）',
    },
  },
  'surface-colour': {
    group: 'basics', name: ['面の色', 'Surface colour'],
    code: ['bg-surface', 'bg-surface-inset'], file: 'src/app/globals.css',
    use: ['重なる面を 1 段ずつ変える色。', 'Nested surfaces, a step apart.'],
    rule: ['新しいカードやパネルは自前の白や黒でなくこの色を使う。', 'A new card or panel takes these, not a white or black of its own.'],
    where: ['home', 'solve'],
    variants: { page: 'ページの地', 'surface-inset': 'パネルの面', surface: 'カードの面', primary: '主ボタンの緑' },
  },
  'sticker-colour': {
    group: 'basics', name: ['ステッカーの色', 'Sticker colour'],
    code: ['STICKER_COLOURS'], file: 'src/lib/cube-colors.ts',
    use: ['図と 3D キューブで共通の 6 色。', 'The six colours, the same in figures and 3D cubes.'],
    where: ['pll', 'solve'],
    variants: { white: '白', yellow: '黄', green: '緑', blue: '青', red: '赤', orange: 'オレンジ' },
  },
  'stage-colour': {
    group: 'basics', name: ['ステージの色', 'Stage colour'],
    code: ['StageMark'], file: 'src/components/SolveStages.tsx',
    use: ['ステージ名の前に置く色の印。帯とタイムラインも同じ色。', 'The mark before a stage’s name; bars and timelines use the same colours.'],
    where: ['solve', 'stats'],
    variants: { cross: 'Cross', f2l1: 'F2L 1', f2l2: 'F2L 2', f2l3: 'F2L 3', f2l4: 'F2L 4', oll: 'OLL', pll: 'PLL', faint: '薄い', tall: '縦長' },
  },
  'text-size': {
    group: 'basics', name: ['文字の大きさ', 'Text size'],
    code: ['text-note', 'text-read', 'text-lead', 'text-hero'], file: 'src/app/globals.css',
    use: ['文字の大きさと、その役割。小さい順。', 'The sizes of words and what each is for, smallest first.'],
    rule: ['大きさは 4 つ。迷ったら順に: 1. ほかの物に添える語か（日付・単位・目盛り・表の見出しと細かい数字・名前の下の 2 行目・札） → 添える。2. 画面の名前か、いちばん見る数字か、打ち込む欄か → 名前と数字。3. トップの入口か、文書の題か → 入口。4. どれでもない（読む文・押す物・区画の見出し） → 読む・押す。画面の幅では変えない。ただし添えるだけは、幅 1024 px からどこでも 12 px。例外は、計測の時間（タイマーの数字）、小さい数字に付く評価の札（9 px。読む語ではなく印）、幅の足りない電話での段階の表と練習の時間の線。', 'Four sizes. In doubt, ask in order: 1. Does it go with something else (a date, a unit, a tick, a table’s head and small figures, a second line under a name, a tag)? Beside. 2. The screen’s name, the figure one looks at most, or a box to type in? Name and figure. 3. An entrance on the top page, or a document’s title? Entrance. 4. None of these (a sentence to read, what one presses, a panel’s heading)? Read and press. The same at every width, but Beside is 12 px everywhere from 1024 px across. Exceptions: the big times (Timer digits), the value tag on a small figure (9 px: a mark, not words to read), and the stages table and a practice’s timeline on a phone too narrow for them.'],
    where: ['home', 'records'],
    variants: { note: '添える（11 px、幅 1024 px から 12 px）', read: '読む・押す（14 px）', lead: '名前と数字（16 px）', hero: '入口（20 px）' },
  },
  corner: {
    group: 'basics', name: ['角丸', 'Corner'],
    code: ['rounded-mark', 'rounded-control', 'rounded-surface', 'rounded-full'], file: 'src/app/globals.css',
    use: ['角の丸みと、その役割。', 'How round a corner is, and what each is for.'],
    rule: ['丸みは 3 つと、丸。迷ったら順に: 1. 札・帯・丸いボタンか → 丸。2. 指より小さく描く印か（グラフの棒・チェックの箱・言葉のそばの色） → 印。3. ほかの物を入れる面か（まるごと押せるカード・パネル・ダイアログ・メニュー・図も） → 面。4. どれでもない（押す物・打ち込む物） → 押す。例外は、切り替えの中の選択肢（外側の溝より 2 px 内側なので 2 px 小さい）と、キューブの絵のステッカー。', 'Three, and round. In doubt, ask in order: 1. A tag, a bar or a round button? Round. 2. Drawn smaller than a finger (a chart’s bar, a tick box, a colour beside words)? Mark. 3. Does it hold other things (also a card pressed as a whole, a panel, a dialog, a menu, a picture)? Surface. 4. None of these (pressed or typed into)? Press. Exceptions: a segmented choice’s options (2 px inside their track, so 2 px less), and a drawn cube’s stickers.'],
    where: ['home', 'solve'],
    variants: { mark: '印（3 px）', control: '押す・打ち込む（8 px）', surface: '面（12 px）', full: '丸' },
  },
  height: {
    group: 'basics', name: ['高さ', 'Height'],
    code: ['h-control', 'h-row', 'min-h-row'], file: 'src/app/globals.css',
    use: ['押す物と打ち込む物の高さと、その役割。', 'How tall what is pressed or typed into is, and what each is for.'],
    rule: ['高さは 2 つ。迷ったら順に: 1. 中身が行の幅を使うか（一覧・設定・メニューの行、フォームの入力欄。クイズの答えと結果の丸い再生も） → 行。中身が多ければ、そのぶん高くなる。2. それ以外（ボタンはどれも） → 並ぶ。ボタンを行の幅に引き伸ばして行の高さにはしない。例外はログインのボタン（入力欄、Google、Apple と同じ大きさ）。指で押す所は、低く描いても 44 px で受ける。例外は、スイッチ（24 px）、押せる札とヒントの印（18 px）、iPhone Duo の横の帯（46 px）、電話での案内の帯（2 行）、トップの入口、文を書く欄。', 'Two. In doubt, ask in order: 1. Does what is in it use the line’s width (a row of a list, of settings or of a menu, a form’s box; a quiz’s answers and a result’s round play too)? Row, taller where what is in it needs it. 2. Else (every button)? In a line. A button is never stretched to its line to become a row. The exception: the buttons to sign in, the size of the boxes, Google’s and Apple’s. A finger’s press is taken over 44 px, however low the part is drawn. Exceptions: the switch (24 px), a tag that is pressed and the hint mark (18 px), iPhone Duo’s side strip (46 px), the guide band on a phone (two lines), an entrance on the top page and a box for some lines of text.'],
    where: ['pll', 'solve'],
    variants: { control: '並ぶ（32 px）', row: '行（44 px 以上）' },
  },
  spacing: {
    group: 'basics', name: ['余白', 'Spacing'],
    code: ['gap-pair', 'gap-item', 'gap-part', 'gap-area', 'gap-group', 'p-surface'], file: 'src/app/globals.css',
    use: ['間の広さと、その役割。', 'How wide a gap is, and what each is for.'],
    rule: ['間は 5 つ。両側にある物で決める。迷ったら順に: 1. 2 つで 1 つの物か（記号とその言葉・同じ物を言う 2 行・数字とその名前） → ひと組。2. 1 行に並ぶ物どうし、同じ仲間の行どうしか → 並び。3. 見出しとその中身か → 見出し。4. 画面の区画どうし、画面の端か → 区画。5. 枠を持たない、見出しの付いたまとまりどうしか → まとまり。面（カード・パネル・ダイアログ）の内側は 12 px。狭くて入らない所（一覧のカード、幅 320 のソルブの枠）は 1 つ下。例外は、切り替えの溝・スイッチ（2 px）、段階の表の列、図、タイマーの数字、文の中の (i) と手順の終わりのボタン。', 'Five, by what stands on the two sides. In doubt, ask in order: 1. Are the two one thing (a sign and its word, two lines that say one thing, a figure and its name)? Pair. 2. Things of one row, or rows of one group? Item. 3. A heading and what it heads? Part. 4. Blocks of a screen, or the screen’s edge? Area. 5. Groups with a heading of their own and no frame round them? Group. The inside of a surface (a card, a panel, a dialog) is 12 px, or a step less where that is too much (a list’s card, a solve’s frame at 320 px). Exceptions: a segmented choice’s track and the switch (2 px), the stages table’s columns, drawings, the timer’s digits, an (i) in words and the buttons at the end of an algorithm.'],
    where: ['home', 'pll'],
    variants: { pair: 'ひと組（4 px）', item: '並び（8 px）', part: '見出し（12 px）', area: '区画（16 px）', group: 'まとまり（32 px）' },
  },
  motion: {
    group: 'basics', name: ['タイマーの動き', 'Timer’s motion'],
    code: ['MOTION'], file: 'src/lib/timer-motion.ts',
    use: ['待機から計測、結果、次の問題までの、画面の移り変わり。値はこの 1 ファイルだけにある。押すと、もう一度動く。', 'How the screen goes from waiting to timing, to the result and on to the next. Its values are in this one file. Press to play it again.'],
    rule: ['迷ったら順に: 1. 前後の両方にある物か（キューブ・時間・枠） → 前の場所と大きさから、新しい所へ動く。2. 同じ所で、言うことが変わる物か（数字・手順・案内） → 前のが消えてから、新しいのが現れる。3. 片方にだけある物か → その場で消えるか、少しずれた所から現れる。動きは位置、拡大、透明度だけで、場所取りは最初の 1 コマで終わる。待つ物は何もなく、次に押すと残りは飛ばす。「動きを減らす」では動かず、入れ替わるだけ。', 'In doubt, ask in order: 1. Is it there before and after (the cube, the time, a panel)? It goes from its old place and size to the new. 2. Does it say something else in the same place (digits, moves, what to do now)? The old fades out, then the new comes in. 3. Is it on one side only? It fades where it is, or comes in from a little beside its place. Transforms and opacities alone: the page is laid out once, in the first frame. Nothing waits for it, and the next press ends what is left. With Reduce Motion nothing travels; things change over in place.'],
    where: ['solve', 'random'],
    variants: { move: '動く', change: '入れ替わる', come: '現れる・消える' },
  },
  icon: {
    group: 'basics', name: ['アイコン', 'Icon'],
    code: ['Icon', 'CloseIcon', 'EditIcon', 'DeleteIcon', 'StarIcon', 'StopwatchIcon', 'AlgorithmsIcon', 'CubeIcon', 'SmartCubeIcon', 'GearIcon', 'PlayIcon', 'StopIcon', 'PauseIcon', 'ReplayIcon', 'SkipIcon', 'NextIcon', 'NeighbourIcon', 'ChevronIcon', 'SlipIcon', 'CopyIcon', 'ShuffleIcon', 'SelectIcon', 'StatsIcon', 'RecordsIcon', 'BOOK_ICON', 'SECTION_ICON'],
    file: UI,
    use: ['線の太さと大きさをそろえた絵。名前で指せる。', 'Drawings of one line and size, each with a name.'],
    rule: ['前後のアイコンは隣の項目へ移るリンクだけに使う。', 'NeighbourIcon is for links to an item’s neighbours only.'],
    where: ['home', 'case', 'solve'],
    variants: {
      close: '閉じる', edit: '鉛筆', delete: 'ごみ箱', 'star-off': '星（なし）', 'star-on': '星（付き）', copy: 'コピー', gear: '歯車', chevron: '矢印（進む）',
      previous: '前へ', next: '次へ', 'next-arrow': '矢印（次）', play: '再生', pause: '一時停止', stop: '停止', replay: 'もう一度', skip: '端まで', shuffle: 'シャッフル', select: 'ケースを選ぶ',
      stopwatch: 'ストップウォッチ', algorithms: 'アルゴリズム', cube: 'キューブ', 'smart-cube': 'スマートキューブ', drills: 'ドリル', stats: '統計', records: '記録', book: '本', slip: '無駄な手',
    },
  },
  brand: {
    group: 'basics', name: ['アプリの名前', 'App name'],
    code: ['BrandStack'], ui: ['AppHeader.logo'], file: 'src/components/BrandName.tsx',
    use: ['CFOP の下に Trainer。横のアイコンと同じ高さに組む。', 'CFOP over Trainer, as tall as the icon beside it.'],
    where: ['home', 'pll'],
    variants: { header: 'ヘッダー', home: 'トップ' },
  },
  loader: {
    group: 'basics', name: ['読み込み中の印', 'Loader'],
    code: ['Loader', 'LoaderArea', 'BusyLabel'], file: UI,
    use: ['待つ間に出す。ボタンの中では文字と入れ替わり、幅は変わらない。', 'Shown while waiting; in a button it takes the words’ place and the width stays.'],
    where: ['solve', 'records'],
    variants: { small: '小', normal: '標準', area: '場所の中央', busy: 'ボタンの中' },
    wide: ['area'],
  },

  // --- Controls
  button: {
    group: 'controls', name: ['ボタン', 'Button'],
    code: ['buttonClass', 'signInButtonClass', 'NEXT_STEP'], file: UI,
    use: ['言葉のあるボタン。種類は 4 つ。', 'A button with words, of four kinds.'],
    rule: ['迷ったら順に: 1. 消すか、取り返しのつかない形で終えるか → 削除。2. ここですることか（1 か所に 1 つ。緑の塗りはこれだけ） → 主。3. 枠があるとうるさいか（行やカードの隅でほかの操作と並ぶ） → 枠なし。4. どれでもない → 副。「オン」は種類ではなく、押した効き目が続いている間の姿で、どのボタンも同じ（灰色の面に太い枠）。Google と Apple は各社の決まりの姿。幅は言葉の分、高さは 32 px で、行の幅に引き伸ばさない（例外はログイン）。置き場所は、何に対するボタンかで決める: 枠や一覧の全体に対するもの → その見出しの行の右。一覧の続きや全部を開くもの（すべて見る） → 一覧の最後の行の下の真ん中。画面の次の一手（次へ・開始） → 真ん中。1 つだけで立つので、言葉が短くても 120 px より狭くしない。', 'In doubt, ask in order: 1. Does it delete, or end something for good? Danger. 2. Is it the one thing to do here (one per place; the only green fill)? Primary. 3. Would a frame be noise (among others in a row, at a card’s corner)? Plain. 4. None of these? Secondary. On is no kind but how any of them looks while what it turned on is on (a grey fill, a thicker line). Google’s and Apple’s look as they ask. As wide as its words and 32 px tall, never stretched to its line (but for signing in). What it is for says where it stands: what acts on a whole panel or list, at the right of its name; what opens the rest of a list, or all of it (Show all), under its last row, in the middle; the screen’s next step (Next, Start), in the middle: it stands alone, so it is never narrower than 120 px, however short its word.'],
    where: ['pll', 'solve', 'account'],
    variants: {
      primary: '主', secondary: '副', plain: '枠なし', danger: '削除', on: 'オン', 'on-words': 'オン（絞り込み中）', google: 'Google', apple: 'Apple',
      'sign-in': 'ログイン（欄と同じ大きさ）', 'next-step': '次の一手（120 px 以上）', icon: 'アイコン付き', disabled: '押せない', busy: '処理中', long: '長い文字',
    },
  },
  'show-all': {
    group: 'controls', name: ['すべて見る', 'Show all'],
    code: ['ShowAll'], file: 'src/components/ShowAll.tsx',
    use: ['一部だけを見せる一覧の、全部への道。', 'The way to every row of a list shown in part.'],
    rule: ['一覧の最後の行の下の真ん中に置く。件数を付ける。見えている行で全部なら出さない。', 'Under the list’s last row, in the middle, with how many there are. Not drawn where the rows shown are all there are.'],
    where: ['stats'],
    variants: { normal: '標準' },
  },
  'key-hint': {
    group: 'controls', name: ['キーの表示', 'Key hint'],
    code: ['KeyHint'], ui: ['KeyHint'], file: UI,
    use: ['ボタンの言葉の後に、同じことをするキーの名前を添える。', 'After a button’s words: the key that does the same.'],
    rule: ['キーボードがありそうな所（主な操作がマウスかトラックパッド、またはキーを 1 度押した後）の、幅 640 px 以上の窓だけに出る。ほかではボタンの言葉だけになる。キーはどこでも効く。', 'Drawn only where a keyboard is likely (a mouse or trackpad is the main pointer, or a key was pressed) in a window from 640 px; elsewhere the button has its words alone. The key works everywhere.'],
    where: ['solve', 'random', 'reps'],
    variants: { normal: '標準' },
  },
  'icon-button': {
    group: 'controls', name: ['アイコンボタン', 'Icon button'],
    code: ['iconButtonClass'], file: UI,
    use: ['絵だけのボタン。種類と高さはボタンと同じ。', 'A button that is only an icon; its kinds and height are a button’s.'],
    rule: ['ヘッダーや単独では副、行やカードの中では枠なし。', 'Secondary in the header or alone, plain within a row or card.'],
    where: ['pll', 'case', 'records'],
    variants: { secondary: '副', plain: '枠なし', starred: '星付き', on: 'オン', disabled: '押せない' },
  },
  'icon-group': {
    group: 'controls', name: ['アイコンの束', 'Icon group'],
    code: ['ICON_GROUP', 'groupedIconButtonClass', 'primaryIconButtonClass'], ui: ['SideStrip.nav'], file: UI,
    use: ['iPhone Duo の横の帯に縦に並ぶボタン。ほかの端末ではヘッダーに出る。', 'The buttons down iPhone Duo’s side strip; in the header everywhere else.'],
    where: ['pll', 'solve'],
    variants: { group: '束', pressed: 'オン', primary: '主ボタン' },
  },
  link: {
    group: 'controls', name: ['文中のリンク', 'Text link'],
    code: ['LINK'], file: UI,
    use: ['文の中や設定の下で動く言葉。文の外ならボタンにする。', 'A word that acts in running text; outside it, use a button.'],
    rule: ['文中や末尾のリンクには下線を付ける。', 'A link in running text or at a page’s foot is underlined.'],
    where: ['support', 'contact'],
    variants: { normal: '標準', disabled: '押せない' },
  },
  copy: {
    group: 'controls', name: ['コピー', 'Copy'],
    code: ['CopyButton', 'CopyText'], ui: ['CopyText'], file: UI,
    use: ['ボタンだけの形と、写す文字ごと囲んだ形。', 'The button alone, or with the text it copies.'],
    where: ['solve', 'account'],
    variants: { button: 'ボタン', text: '文字と一緒', long: '長い文字' },
    wide: ['text', 'long'],
  },
  segmented: {
    group: 'controls', name: ['切り替え', 'Segmented'],
    code: ['Segmented'], ui: ['Segmented'], file: UI,
    use: ['少ない選択肢から 1 つ。全部を並べて見せる。多い時はプルダウン、オンとオフはスイッチ。', 'One of a few, all in sight; Select for a longer list, Switch for on and off.'],
    rule: ['選択中は浮いた面。緑では塗らない。', 'The chosen one is a raised white pill, never the green fill.'],
    where: ['home', 'stats', 'case'],
    variants: { normal: '標準', icons: 'アイコンだけ', mono: '手順（等幅）', swatches: '色', picker: 'フォームの色とアイコン', vertical: '縦並び', none: '未選択', disabled: '一部押せない' },
    wide: ['vertical'],
  },
  select: {
    group: 'controls', name: ['プルダウン', 'Select'],
    code: ['Select'], ui: ['Select'], file: UI,
    use: ['並べきれない選択肢から 1 つ（言語など）。開くと端末の一覧が出る。', 'One of a list too long to show; opens the device’s own list.'],
    where: ['home', 'solve'],
    variants: { normal: '標準', placeholder: '未選択', disabled: '押せない', long: '長い文字' },
  },
  switch: {
    group: 'controls', name: ['スイッチ', 'Switch'],
    code: ['Switch'], ui: ['Switch'], file: UI,
    use: ['オンとオフ。すぐ効く設定に使う。', 'On or off, taking effect at once.'],
    where: ['solve', 'random', 'console'],
    variants: { on: 'オン', off: 'オフ', disabled: '押せない' },
  },
  slider: {
    group: 'controls', name: ['スライダー', 'Slider'],
    code: ['Slider'], ui: ['Slider'], file: UI,
    use: ['順に並んだ値から 1 つ。値は右に出る。', 'One of values in order, written at its right.'],
    where: ['solve', 'console'],
    variants: { stops: '目盛りあり', many: '目盛りなし（値が多い）', disabled: '押せない' },
  },
  checkbox: {
    group: 'controls', name: ['チェックの箱', 'Tick box'],
    code: ['Tick'], file: 'src/components/CaseLabelMenus.tsx',
    use: ['いくつでも選べる時の箱。行やカード全体が押せる。', 'Where any number can be chosen; the whole row or card is pressed.'],
    rule: ['印は文字の ✓ ではなく描いた線にする。', 'Its mark is drawn, never the character ✓.'],
    where: ['pll', 'case'],
    variants: { on: 'オン', off: 'オフ' },
  },
  input: {
    group: 'controls', name: ['入力欄', 'Input'],
    code: ['INPUT', 'INPUT_ROW', 'TEXTAREA'], file: UI,
    use: ['文字を打つ所。ボタンと同じ高さと角丸。', 'Where words are typed, a button’s height and corner.'],
    where: ['account', 'contact', 'case'],
    variants: { empty: '空', filled: '入力済み', disabled: '押せない', row: '行の幅いっぱい（フォーム）', textarea: '複数行' },
    wide: ['textarea'],
  },
  'label-menu': {
    group: 'controls', name: ['表示するケースのメニュー', 'Show label menu'],
    code: ['ShowLabelMenu'], ui: ['ShowLabelMenu.button', 'ShowLabelMenu'], file: 'src/components/CaseLabelMenus.tsx',
    use: ['一覧に出すケースをラベルで選ぶ。押すとメニューが開く。', 'Chooses the cases a list shows by label; opens a menu.'],
    where: ['pll', 'oll', 'f2l'],
    variants: { all: 'すべて', label: 'ラベルで絞り込み', long: '長いラベル名' },
  },
  'label-button': {
    group: 'controls', name: ['ラベルのボタン', 'Label button'],
    code: ['CaseLabelButton'], ui: ['CaseLabelButton', 'CaseLabelMenu'], file: 'src/components/CaseLabelMenus.tsx',
    use: ['ケースのページで、そのケースのラベルを見て変える。', 'On a case’s page: its labels, and the menu that changes them.'],
    where: ['case'],
    variants: { normal: '標準' },
  },
  swatches: {
    group: 'controls', name: ['色選び', 'Swatches'],
    code: ['Swatches'], ui: ['Swatches'], file: 'src/components/SolveSettings.tsx',
    use: ['キューブの 6 色から 1 つ。設定の中で使う。', 'One of the cube’s six colours, in the settings.'],
    rule: ['選択中は濃い輪で囲む。', 'The chosen one has a dark ring.'],
    where: ['solve', 'random'],
    variants: { normal: '標準', narrowed: '一部選べない', disabled: '押せない' },
  },
  steps: {
    group: 'controls', name: ['コマ送り', 'Step buttons'],
    code: ['StepButtons'], ui: ['StepButtons'], file: 'src/components/CubeSteps.tsx',
    use: ['キューブを 1 手ずつ進めて戻す。', 'Steps a cube through its moves.'],
    where: ['case', 'solve'],
    variants: { normal: '標準', play: '再生付き', quiet: '枠なし', start: '最初（戻れない）' },
  },
  'replay-speed': {
    group: 'controls', name: ['再生の速さ', 'Replay speed'],
    code: ['ReplaySpeedControl'], ui: ['ReplaySpeed', 'ReplaySpeed.bubble'], file: 'src/components/ReplaySpeed.tsx',
    use: ['再生の速さ。押すと縦のスライダーが出る。', 'How fast a replay plays; opens a slider.'],
    where: ['solve', 'random'],
    variants: { normal: '標準' },
  },
  penalty: {
    group: 'controls', name: ['ペナルティの切り替え', 'Penalty switch'],
    code: ['PenaltySwitch'], ui: ['PenaltySwitch', 'PenaltySwitch.time', 'PenaltySwitch.set'], file: 'src/components/SolvePenalty.tsx',
    use: ['手で計ったソルブの時間。結果と、記録のそのページにある。時間か旗を押すと、+2 と DNF が旗の所から出る。選ぶと付き、もう一度選ぶと外れる。同時に付くのは 1 つ。', 'The time of a solve timed by hand, on its result and on its page in the records. A press on the time or its flag brings +2 and DNF out of the flag’s place; one chosen is set, chosen again it is taken off, one at a time.'],
    rule: ['押せる数字はこれだけ。旗がその印なので、旗のない時間は押せない。ほかの所を押すと閉じ、その 1 回はほかに何もしない（次へと、パネルの上の 1 行だけは、そのまま効く）。', 'The one figure that is pressed: its flag says so, and a time without the flag is not. A press elsewhere closes it and does nothing more (but on Next and on the line over the panel, which it presses).'],
    where: ['solve', 'records'],
    variants: { off: '旗だけ', plus2: '+2', dnf: 'DNF', open: '開いたところ' },
  },
  favourite: {
    group: 'controls', name: ['お気に入りの星', 'Favourite star'],
    code: ['FavoriteButton'], ui: ['FavoriteButton'], file: 'src/components/SolvePenalty.tsx',
    use: ['ソルブをお気に入りにする。', 'Stars a solve.'],
    where: ['records'],
    variants: { off: 'なし', on: '付き' },
  },
  share: {
    group: 'controls', name: ['共有ボタン', 'Share button'],
    code: ['ShareButton', 'PracticeShareButton'], ui: ['SolveShare.button'], file: 'src/components/SolveShare.tsx',
    use: ['結果の画像とリンクを共有する。', 'Shares a result’s image and link.'],
    where: ['solve', 'random'],
    variants: { normal: '標準' },
  },
  'cube-connection': {
    group: 'controls', name: ['キューブの接続', 'Cube connection'],
    code: ['CubeConnection'], ui: ['CubeConnection'], file: 'src/components/SolveToolbar.tsx',
    use: ['スマートキューブをつなぐ。つながると名前と電池に変わる。', 'Connects a smart cube; then its name and battery.'],
    where: ['solve', 'random', 'auf'],
    variants: { now: '今の状態' },
  },
  'app-store-badge': {
    group: 'controls', name: ['App Store のバッジ', 'App Store badge'],
    code: ['AppStoreBadge'], ui: ['AppStoreBadge'], file: 'src/components/AppStoreBadge.tsx',
    use: ['App Store のアプリのページへ。Web 版だけ。', 'To the app’s App Store page. On the website only.'],
    rule: ['Apple の画像をそのまま、高さ 40 px、まわりを 10 px 以上あける。', 'Apple’s own picture unchanged, 40 px high, 10 px clear all round.'],
    where: ['home'],
    variants: { normal: '標準', words: '画像が届かないとき' },
  },

  // --- Surfaces
  header: {
    group: 'surfaces', name: ['ヘッダー', 'Header'],
    code: ['AppHeader', 'HeaderPageLink'], ui: ['AppHeader', 'HeaderTitle', 'HeaderPageLink'], file: 'src/components/AppHeader.tsx',
    use: ['戻る、画面名、ロゴ、ほかの画面へのリンク。', 'Back, the screen’s name, the logo and links to other screens.'],
    rule: ['今いる所と行ける所だけを置く。画面の中身を変える操作は、変わる物のすぐ上に置く。ほかの画面へのリンクは、ロゴが今のまま出るだけの空きがあれば、アイコンの横に名前を出す。', 'Only where you are and where you can go; what changes the content sits right above it. A link to another screen has its name beside its icon where that leaves the logo as it is.'],
    where: ['pll', 'case', 'solve'],
    variants: { list: '一覧', case: 'ケースのページ', timer: 'タイマー' },
    wide: true,
  },
  panel: {
    group: 'surfaces', name: ['パネル', 'Panel'],
    code: ['Panel'], ui: ['Panel'], file: UI,
    use: ['名前のある区画。中にカードや行を置く。名前がいらなければカード。', 'A named section holding cards or rows; without a name, a card.'],
    where: ['home', 'solve', 'stats'],
    variants: { normal: '標準', info: '(i) 付き', action: '右にボタン', 'wrap-action': '右に入らない切り替えは下の行', aside: '右に補足' },
    pairs: true,
    wide: true,
  },
  card: {
    group: 'surfaces', name: ['カード', 'Card'],
    code: ['CARD'], file: UI,
    use: ['1 つのまとまり。パネルより 1 段明るい。', 'One thing of its own, a step lighter than a panel.'],
    where: ['records', 'account'],
    variants: { normal: '標準', 'in-panel': 'パネルの中' },
    pairs: true,
    wide: true,
  },
  settings: {
    group: 'surfaces', name: ['設定の行', 'Setting row'],
    code: ['SettingRow', 'SettingsGroup', 'DialogRow'], ui: ['SettingRow', 'SettingsGroup', 'DialogRow'], file: UI,
    use: ['左に名前、右に操作。別の画面やダイアログを開く時は矢印の行。', 'A name and its control; a row with an arrow where it opens a dialog.'],
    where: ['home', 'solve', 'console'],
    variants: { switch: 'スイッチ', segmented: '切り替え', detail: '補足付き', stacked: '2 段', open: '開く行（矢印）', group: '行の束' },
    pairs: true,
    wide: true,
  },
  dialog: {
    group: 'surfaces', name: ['ダイアログ', 'Dialog'],
    code: ['AppModal', 'TitleBar'], ui: ['AppModal', 'TitleBar'], file: 'src/components/AppModal.tsx',
    use: ['今の画面の上で済む用事。続けて見る物はページにする。', 'Something done over the screen; what is read or returned to is a page.'],
    where: ['solve', 'account', 'home'],
    variants: { normal: '標準', roomy: '少し広い', wide: '広い' },
  },
  menu: {
    group: 'surfaces', name: ['一覧の上の行', 'Row above a list'],
    code: ['ListTools'], ui: ['ListTools'], file: 'src/components/ListTools.tsx',
    use: ['左に出すケースのメニュー、右に表示の設定。', 'What the list shows at the left, its display settings at the right.'],
    where: ['pll', 'oll', 'f2l'],
    variants: { normal: '標準', narrowed: '絞り込み中' },
    wide: true,
  },
  'picking-bar': {
    group: 'surfaces', name: ['ケースを選ぶ間のバー', 'Picking bar'],
    code: ['LabelPickingBar'], ui: ['LabelPickingBar'], file: 'src/components/LabelPickingBar.tsx',
    use: ['ラベルのケースを選ぶ間、一覧の上に出てヘッダーの下に残る。', 'In the menu’s place while a label’s cases are chosen; stays under the header.'],
    rule: ['ヘッダーの中には置かない。出ている間はランダムを隠す。', 'Never in the header; Random is hidden meanwhile.'],
    where: ['pll', 'oll', 'f2l'],
    variants: { learning: '練習中', own: '自分のラベル', long: '長いラベル名' },
    wide: true,
  },
  'guide-band': {
    group: 'surfaces', name: ['使い方の帯', 'Guide band'],
    code: ['GuideBand', 'DrillUseGuide', 'DrillResultGuide'], ui: ['DrillGuide'], file: 'src/components/GuideBand.tsx',
    use: ['1 行の説明。押すと手順まで開く。', 'One line that opens to the steps.'],
    where: ['auf', 'reps', 'slots'],
    variants: { use: '使い方', result: '結果の読み方', 'one-line': '1 行に収める' },
    pairs: true,
    wide: true,
  },
  tile: {
    group: 'surfaces', name: ['入口のタイル', 'Home tile'],
    code: ['HomeTile'], ui: ['LandingPage.entry'], file: 'src/components/LandingPage.tsx',
    use: ['トップから各画面へ入る。', 'The way into each screen from the top page.'],
    where: ['home'],
    variants: { solve: 'ソルブ', algorithms: 'アルゴリズム', wide: '横いっぱい' },
    wide: ['wide'],
  },
  intro: {
    group: 'surfaces', name: ['ページの紹介', 'Page intro'],
    code: ['PageIntro'], ui: ['PageIntro'], file: 'src/components/PageIntro.tsx',
    use: ['ページの終わりで、何のページかを数行で言う。', 'A page’s last panel: what the page is for.'],
    where: ['home', 'pll', 'oll', 'f2l'],
    variants: { normal: '標準' },
    wide: true,
  },
  footer: {
    group: 'surfaces', name: ['フッターのリンク', 'Footer links'],
    code: ['PublicLinks'], ui: ['PublicLinks', 'AppFooter'], file: 'src/components/PublicLinks.tsx',
    use: ['プライバシーとサポートへのリンク。', 'Links to the privacy policy and support.'],
    where: ['home', 'account'],
    variants: { normal: '標準' },
  },

  // --- Words
  heading: {
    group: 'words', name: ['見出し', 'Heading'],
    code: ['LABEL'], file: UI,
    use: ['分類の名前。パネルの名前は「パネル」。', 'A section’s name; a panel’s is Panel’s own.'],
    where: ['pll', 'helpTexts', 'random'],
    variants: { list: '一覧の分類', section: '開発者の画面の区画', label: '小見出し' },
  },
  guide: {
    group: 'words', name: ['案内文', 'Guiding text'],
    code: ['GUIDE', 'NoCases', 'StatusLine'], ui: ['NoCases', 'EmptyLabel', 'StatusLine'], file: UI,
    use: ['次にすることか、まだ空の所に何が入るかを言う。', 'What to do now or next, or what will be in a place still empty.'],
    rule: ['見た目は GUIDE の 1 つだけ。読む文なので色は補助。空の所では中央、ほかは左から。', 'One look, GUIDE, in secondary as a sentence to read: centred alone in an empty space, else from the left.'],
    where: ['solve', 'pll', 'stats'],
    variants: { left: '左から', empty: '空の所', status: '状態の行', 'no-cases': 'ケースがない' },
    wide: ['empty', 'status', 'no-cases'],
  },
  info: {
    group: 'words', name: ['説明の (i)', 'Info tip'],
    code: ['InfoTip', 'HELP_BUBBLE', 'HelpBody'], ui: ['InfoTip', 'InfoTip.bubble'], file: 'src/components/InfoTip.tsx',
    use: ['名前のすぐ後に置く。押すと説明の吹き出しが出る。', 'Right after a name; opens a bubble that explains it.'],
    rule: ['それが何か、どう使うかの順に 2 から 4 文。', 'What it is, then how it is used, in 2 to 4 sentences.'],
    where: ['pll', 'solve', 'helpTexts'],
    variants: { closed: '閉じた形', open: '吹き出し' },
  },
  message: {
    group: 'words', name: ['警告とエラー', 'Warning and error'],
    code: ['ERROR_TEXT', 'NOTICE_TEXT', 'role="alert"'], file: UI,
    use: ['うまくいかなかったことと、できること。色は赤、注意はアンバー。', 'What went wrong and what can be done: rose, or amber for a warning.'],
    rule: ['赤とアンバーは 1 色ずつ。どの面でも 4.5:1 以上で読める濃さ。', 'One red and one amber, which read at 4.5:1 or more on every surface.'],
    where: ['account', 'contact', 'solve'],
    variants: { error: 'エラー', warning: '警告' },
  },
  chip: {
    group: 'words', name: ['札', 'Chip'],
    code: ['MarkChip', 'LinkChip', 'STATUS_TAG'], ui: ['MarkChip', 'LinkChip'], file: UI,
    use: ['短い名前。押すと移る札は実線と矢印、押せない札は破線。', 'A short name: a solid outline and a chevron where it leads to a page, dashed where it is not pressed.'],
    rule: ['押せるかどうかは形で示す。', 'What can be pressed is told by its shape.'],
    where: ['solve', 'stats', 'case'],
    variants: { link: '移る札', mark: '押せない札', status: '状態の札' },
  },
  'value-tag': {
    group: 'words', name: ['評価の札', 'Value tag'],
    code: ['ValueTag', 'BestTag', 'StageTag'], file: 'src/components/SolveEvaluation.tsx',
    use: ['数字の角に付き、いつもとの違いを言う。', 'On a figure’s corner: how it compares with the usual.'],
    rule: ['小さい数字に付く札は 9 px。読む語ではなく印なので、文字の大きさの決まりの例外。数字に重ねず、1 px 以上空ける。大きい時間の札は「添える」。', 'On a small figure 9 px: a mark, not words to read, so apart from the sizes of words. Never on the digits, 1 px or more over them. On the big time it is Beside.'],
    where: ['solve', 'records'],
    variants: { best: 'Best', fast: 'Fast', slow: 'Slow', lg: '大きい時間に', sm: '数値に' },
  },
  'timer-badge': {
    group: 'words', name: ['計測方法の印', 'Timer badge'],
    code: ['TimerBadge'], ui: ['TimerBadge'], file: 'src/components/SolveRecords.tsx',
    use: ['手で計ったかスマートキューブか。', 'Timed by hand or by a smart cube.'],
    where: ['records', 'case'],
    variants: { hand: '手', cube: 'スマートキューブ' },
  },
  'label-mark': {
    group: 'words', name: ['ラベルの印', 'Label mark'],
    code: ['LabelMark', 'SelectedMark', 'CaseLabelMarks'], ui: ['CaseLabelMarks'], file: 'src/components/CaseLabelMarks.tsx',
    use: ['ラベルの色と絵。カードには絵だけを並べる。', 'A label’s colour and icon; cards show the icons alone.'],
    where: ['pll', 'case'],
    variants: { learning: '練習中', learned: '習得済み', fixed: '2-Look', own: '自分のラベル', selected: '選んだケース', row: 'カードの上' },
  },
  'colour-mark': {
    group: 'words', name: ['色の印', 'Colour mark'],
    code: ['CrossColourMark', 'CubeColourMark', 'JoinedColours', 'ColourUnderline'], ui: ['CrossColourMark'], file: 'src/components/CubeColourMark.tsx',
    use: ['キューブの色を小さく示す。', 'A cube’s colour, small.'],
    where: ['records', 'stats', 'f2l'],
    variants: { cross: 'クロスの色', colour: '1 色', joined: '2 色', underline: '下線（ペアの 2 色）' },
  },
  battery: {
    group: 'words', name: ['電池', 'Battery'],
    code: ['BatteryLevel'], file: 'src/components/BatteryLevel.tsx',
    use: ['スマートキューブの電池の残り。', 'What is left of the smart cube’s battery.'],
    where: ['solve'],
    variants: { full: '多い', half: '半分', low: '少ない', labelled: '数字付き' },
  },

  // --- Cube
  figure: {
    group: 'cube', name: ['ケースの図', 'Case figure'],
    code: ['PllLLView', 'OLLLLView', 'F2L3DPlayer', 'LastLayerPlayer'], file: 'src/components/PllLLView.tsx',
    use: ['一覧と名前の横に置く平らな図。動かす時は 3D キューブ。', 'The flat drawing in lists and beside names; to play it, the 3D cube.'],
    where: ['pll', 'oll', 'f2l'],
    variants: { pll: 'PLL', oll: 'OLL', f2l: 'F2L', small: '小' },
  },
  cube: {
    group: 'cube', name: ['3D キューブ', '3D cube'],
    code: ['VirtualCube'], ui: ['VirtualCube'], file: 'src/components/VirtualCube.tsx',
    use: ['回して見る、手順を動かす。このページでは一度に 1 つだけ動く。', 'Turned and played; one at a time on this page.'],
    where: ['solve', 'case', 'random'],
    variants: { full: '全色', f2l: 'F2L', oll: 'OLL', pll: 'PLL' },
  },
  'case-card': {
    group: 'cube', name: ['ケースのカード', 'Case card'],
    code: ['CaseCard', 'CaseCardStats'], ui: ['PllGrid.case', 'OLLGrid.case', 'F2LGrid.case', 'CaseCardStats'], file: 'src/components/CaseCard.tsx',
    use: ['一覧の 1 件。名前、ラベル、図、タイム。', 'A case in its list: name, labels, figure and times.'],
    where: ['pll', 'oll', 'f2l'],
    variants: { normal: '標準', times: 'タイムとラベル付き', unpicked: '選ぶ間（オフ）', picked: '選ぶ間（オン）' },
  },
  moves: {
    group: 'cube', name: ['手順', 'Moves'],
    code: ['Tokens', 'ScrambleMoves'], ui: ['ScrambleMoves'], file: 'src/components/CubeSteps.tsx',
    use: ['等幅の回転記号。再生すると今の手に線が付く。', 'Notation in monospace; the move being played is marked.'],
    where: ['case', 'solve'],
    variants: { plain: '標準', playing: '再生中', undo: '戻す手', slip: '無駄な手' },
    wide: true,
  },
  scramble: {
    group: 'cube', name: ['スクランブル', 'Scramble'],
    code: ['ScrambleHead'], ui: ['ScrambleHead'], file: 'src/components/SolveScreens.tsx',
    use: ['ソルブの前に回す手順。タイマーの画面では枠だけ、ドリルでは下に状態の行が付く。', 'The moves before a solve; a drill’s has a status line under them.'],
    where: ['solve', 'random'],
    variants: { ready: '標準', following: '回している途中', loading: '準備中', failed: '作れなかった', result: '結果の中' },
    pairs: true,
    wide: true,
  },
  'algorithm-row': {
    group: 'cube', name: ['アルゴリズムの行', 'Algorithm row'],
    code: ['AlgorithmRow'], ui: ['AlgorithmRow'], file: 'src/components/AlgorithmRow.tsx',
    use: ['ケースのアルゴリズム 1 つ。再生、星、編集、削除。', 'One of a case’s algorithms: play, star, edit, delete.'],
    where: ['case'],
    variants: { starred: '星付き・タイムあり', plain: '星なし', playing: '再生中', long: '長い手順' },
    wide: true,
  },
  neighbours: {
    group: 'cube', name: ['前後へのリンク', 'Neighbour links'],
    code: ['CaseNeighbours', 'RecordNeighbours'], ui: ['CaseNeighbours', 'RecordNeighbours'], file: 'src/components/CaseNeighbours.tsx',
    use: ['一覧の隣へ移る。ケースは図と名前、記録はタイムと日時。', 'To the next in the list: a case’s figure and name, a record’s time and date.'],
    where: ['case', 'records'],
    variants: { case: 'ケース', record: '記録', 'record-end': '記録（片側だけ）' },
    pairs: true,
    wide: true,
  },

  // --- Records and results
  'timer-digits': {
    group: 'records', name: ['タイマーの数字', 'Timer digits'],
    code: ['TimerDigits', 'ReplayClock'], ui: ['TimerDigits'], file: 'src/components/TimerDigits.tsx',
    use: ['画面でいちばん大事な時間。表や行では普通の数字。', 'A screen’s main time; plain figures in tables and rows.'],
    where: ['solve', 'random', 'stats'],
    variants: { plain: '標準', held: '押している（赤）', ready: '離すと開始（緑）', dnf: 'DNF', plus2: '+2', minutes: '1 分以上', md: '中', replay: '再生中の時計' },
    pairs: true,
    wide: true,
  },
  'timer-face': {
    group: 'records', name: ['タイマー', 'Timer'],
    code: ['TimerFace', 'NextAction', 'TimerProblem', 'DnfButton'], ui: ['TimerFace', 'TimerFace.area', 'TimerFace.next', 'TimerFace.problem', 'DnfButton'], file: 'src/components/TimerFace.tsx',
    use: ['結果が出るまでのタイマー。数字の下の 1 行が、次にすることを伝える。スマートキューブでは、最初の回転までは開始のしかた、そのあとは DNF を出す。', 'The timer until there is a result; one line under the digits says what to do now. With a smart cube it says how to start until the first turn, and has DNF from then on.'],
    rule: ['開始はキューブの下の空いた所を長押ししたときだけ。停止はどこを押しても。数字のまわりには何も描かない。', 'A hold in the room under the cube starts, and nowhere else; a press anywhere stops. Nothing is drawn round the digits.'],
    where: ['solve', 'random', 'reps', 'slots'],
    variants: { rest: '待機', held: '押している', ready: '離すと開始', timing: '計測中', cube: 'スマートキューブ', 'cube-timing': 'スマートキューブの計測中', problem: 'つながらない' },
    pairs: true,
    wide: true,
  },
  'judged-time': {
    group: 'records', name: ['結果の時間', 'Judged time'],
    code: ['JudgedTime', 'AverageLine', 'BestValue'], ui: ['ResultTime.judged', 'ResultTime.averages'], file: 'src/components/SolveEvaluation.tsx',
    use: ['結果の時間と、その下の ao5 / ao12。', 'A result’s time, and ao5 / ao12 under it.'],
    where: ['solve', 'random'],
    variants: { best: '自己ベスト', averages: 'ao5 / ao12', 'averages-best': 'ao5 / ao12（ベスト）' },
    pairs: true,
    wide: true,
  },
  figures: {
    group: 'records', name: ['数値', 'Figures'],
    code: ['Figure', 'Figures', 'FIGURE_LABEL', 'SolveFigures'], ui: ['Figures', 'Figure'], file: 'src/components/Figure.tsx',
    use: ['名前と値の組を横に並べる。', 'Names over values, side by side.'],
    rule: ['数値は押せない（旗の付いた時間だけが例外。ペナルティの切り替え）。', 'Figures are never pressed (but a time with its flag: the penalty switch).'],
    where: ['solve', 'records', 'stats'],
    variants: { plain: '標準', fill: '横いっぱい', solve: 'ソルブの結果', best: 'ベスト付き' },
    pairs: true,
    wide: true,
  },
  'record-row': {
    group: 'records', name: ['記録の行', 'Record row'],
    code: ['SolveRow', 'TimeRow'], ui: ['SolveRow', 'TimeRow'], file: 'src/components/SolveRecords.tsx',
    use: ['一覧の 1 件。行全体が押せる。', 'One record in a list; the whole row is pressed.'],
    where: ['records', 'case', 'stats'],
    variants: { cube: 'スマートキューブ', hand: '手', plus2: '+2・お気に入り', dnf: 'DNF', part: 'ケースの時間つき', practice: '練習のタイム', 'practice-cube': '練習のタイム（スマートキューブ）' },
    pairs: true,
    wide: true,
  },
  'case-rows': {
    group: 'records', name: ['ケースの行', 'Case rows'],
    code: ['CaseRows', 'SplitBar', 'CasePicture', 'PartMark'], ui: ['CaseRows', 'SplitBar', 'CasePicture', 'PartMark'], file: 'src/components/CaseRows.tsx',
    use: ['ケースごとの平均。絵、回数、Time、Recog、Exec と横棒。押すと、そのケースが出たソルブの一覧。', 'Each case’s means: its picture, count, Time, Recog, Exec and a bar. A press opens the solves it came up in.'],
    rule: ['棒の長さは Time。同じ種類のいちばん遅いケースを端までとし、色はステージの色（F2L は緑、OLL は黄、PLL は赤）で、左の薄い所が Recog（待っている時間）、右の濃い所が Exec（動いている時間）。名前の前の小さい四角が、棒のどちらかを示す。', 'A bar is as long as Time, the slowest of its kind the full width; in the stage’s colour (F2L green, OLL yellow, PLL red), the fainter part at the left is Recog (waiting), the full one at the right Exec (moving). The small square before a name says which part it is.'],
    where: ['stats'],
    variants: { wide: '広い所', narrow: '狭い所' },
    pairs: true,
    wide: true,
  },
  'record-line': {
    group: 'records', name: ['記録の日時と操作', 'Record line'],
    code: ['RecordLine', 'DeleteRecord'], ui: ['RecordLine', 'RecordLine.when', 'RecordLine.delete'], file: 'src/components/RecordLine.tsx',
    use: ['パネルの上の 1 行。左に星と、いつ、どう計ったか、右に共有と削除。', 'A line over the panel: at the left the star and when and how it was timed, at the right Share and Delete.'],
    where: ['solve', 'random', 'records'],
    variants: { hand: '手', cube: 'スマートキューブ', practice: '練習' },
  },
  stages: {
    group: 'records', name: ['ステージの表', 'Stages table'],
    code: ['SolveStages'], ui: ['SolveStages'], file: 'src/components/SolveStages.tsx',
    use: ['「段階」のパネル。Cross から PLL までの内訳。行を押すとそこから再生する。', 'Cross to PLL; a row pressed plays from there.'],
    where: ['solve', 'records'],
    variants: { normal: '標準', hints: 'ヒントの印付き', playing: '再生中', judged: '評価付き' },
    pairs: true,
    wide: true,
  },
  'stage-bar': {
    group: 'records', name: ['ステージの帯', 'Stage bar'],
    code: ['StageBar'], ui: ['StageBar'], file: 'src/components/SolveStages.tsx',
    use: ['1 回のソルブの配分を 1 本で見せる。', 'A solve’s shares in one bar.'],
    rule: ['ステージの色の薄い所が Recog、濃い所が Exec。タイムラインと同じ。1 px に満たない Recog は描かず、その分も濃い色にする。', 'The fainter part of a stage’s colour is its Recog, the full one its Exec, as on the timeline. A Recog of under a pixel is not drawn: the piece is all in the full colour.'],
    where: ['records', 'stats'],
    variants: { normal: '標準', dnf: 'DNF（途中まで）' },
    wide: true,
  },
  'recog-share': {
    group: 'records', name: ['認識の割合', 'Recognition share'],
    code: ['RecogShare', 'RecogRing', 'RECOGNITION_ARC', 'EXECUTION_ARC'], ui: ['RecogShare'], file: 'src/components/SolveStages.tsx',
    use: ['全体のうち、見て考えた時間の割合。', 'The share of the time spent looking.'],
    rule: ['輪は上から時計回りに、薄い灰色が Recog、残りの濃い灰色が Exec。ステージの帯と同じ順で、全部のステージの合計なので色は付けない。低くて良いときは数字だけが緑になり、輪は変わらない。', 'The ring goes clockwise from the top: the faint grey is Recog, the strong rest Exec, in the stage bar’s order, and without a colour as it is of every stage. When it is low, which is good, only the figure turns green, never the ring.'],
    where: ['solve', 'records', 'stats'],
    variants: { normal: '標準', low: '低い（良い）' },
  },
  'hint-mark': {
    group: 'records', name: ['ヒントの印', 'Hint mark'],
    code: ['HintMark'], ui: ['SolveStages.hint'], file: 'src/components/SolveStages.tsx',
    use: ['手順の行の終わり。押すと最短手順が開く。数字は減らせる手数。', 'At the end of a row’s moves; opens the fewest moves. The number is how many fewer.'],
    rule: ['その場で開く物は、色の付いた小さい箱。', 'What opens in place is a small tinted box.'],
    where: ['solve', 'records'],
    variants: { hint: '減らせる', done: '最短', unknown: '計算前', waiting: '計算中' },
  },
  'slip-mark': {
    group: 'records', name: ['無駄な手の印', 'Slip mark'],
    code: ['SlipMark'], ui: ['SolveStages.slip'], file: 'src/components/SolveStages.tsx',
    use: ['その行に、余分に回した手がある。', 'The row has a face turned more than needed.'],
    where: ['solve', 'records'],
    variants: { normal: '標準' },
  },
  timeline: {
    group: 'records', name: ['タイムライン', 'Timeline'],
    code: ['ReplayControls', 'PracticeRuns'], ui: ['ReplayControls', 'PracticeResult.timeline'], file: 'src/components/ReplayControls.tsx',
    use: ['再生の位置。線を押すかなぞると、その時間へ移る。', 'Where a replay is; press or drag the line to go to a time.'],
    rule: ['ソルブの線は、ステージの色の薄い所が認識（Recog）、濃い所が実行（Exec）。長さは「段階」の表の Recog と同じ。まだ再生していない所は、両方とも暗い。', 'On a solve’s line the fainter part of a stage’s colour is its recognition (Recog), the stronger its execution (Exec), as long as the stages table’s Recog. What has not played is dimmed, both alike.'],
    where: ['solve', 'random'],
    variants: { solve: 'ソルブ', practice: '練習' },
    pairs: true,
    wide: true,
  },
  'progress-chart': {
    group: 'records', name: ['推移のグラフ', 'Progress chart'],
    code: ['ProgressChart'], ui: ['ProgressChart'], file: 'src/components/StatsCharts.tsx',
    use: ['期間ごとの平均とベスト。', 'The mean and best of each period.'],
    where: ['stats'],
    variants: { normal: '標準', few: '点が少ない' },
    pairs: true,
    wide: true,
  },
  'stage-trend': {
    group: 'records', name: ['段階の推移のグラフ', 'Stage progress chart'],
    code: ['StageTrendChart', 'StageTrend', 'RECOGNITION_FILL', 'EXECUTION_FILL'], ui: ['StageTrendChart', 'StageTrend', 'StageTrendChart.key'], file: 'src/components/StageTrend.tsx',
    use: ['期間ごとの平均のソルブを、段階の時間で積み上げた棒。推移のグラフは 1 つの値で、これは全体と内訳。', 'Each period’s mean solve as a bar of its stages’ times. The progress chart is of one figure; this one of the whole and its parts.'],
    rule: ['0 から始まり、短いほど良い。各ステージは、下の薄い所が Recog、上の濃い所が Exec。上の数字の名前が色の説明を兼ね、右上の灰色の 2 つが濃さの説明。ソルブのない期間は空ける。ほかの 2 倍を超える棒は上を切り、値を書く。', 'From 0 up: shorter is better. Each stage is its Recog, fainter, at the foot, then its Exec. The names over it are the key to the colours, the two greys at the top right to the shades. A period without a solve stays empty; a bar over twice the others is cut, with its time over it.'],
    where: ['stats'],
    variants: { normal: '標準', cut: '飛び抜けて遅い期間', few: '期間が少ない' },
    pairs: true,
    wide: true,
  },
  'cross-chart': {
    group: 'records', name: ['Cross のグラフ', 'Cross chart'],
    code: ['CrossChart'], ui: ['CrossChart', 'CrossChart.few'], file: 'src/components/StatsCharts.tsx',
    use: ['Cross 1 回ごとの手数とタイム。緑の線は、枠の Moves と Time の平均。', 'Each cross by its moves and time; the green lines are the card’s own Moves and Time.'],
    rule: ['点は押せない。点が入りきらない数では、1 つの点が何回分かを下に書く。', 'No dot is pressed. Where there are too many for a dot each, the key says how many a dot stands for.'],
    where: ['stats'],
    variants: { normal: '標準', many: '回数が多い', few: '5 回未満' },
    pairs: true,
    wide: true,
  },
  activity: {
    group: 'records', name: ['練習の記録表', 'Activity grid'],
    code: ['ActivityGrid'], ui: ['ActivityGrid'], file: 'src/components/StatsCharts.tsx',
    use: ['1 日ごとの練習量。', 'How much was done each day.'],
    where: ['stats'],
    variants: { normal: '標準', empty: '空' },
    wide: true,
  },
  session: {
    group: 'records', name: ['セッションの表', 'Session stats'],
    code: ['SessionStats'], ui: ['SessionStats'], file: 'src/components/SessionStats.tsx',
    use: ['今の練習の平均と、ケースごとの内訳。', 'This practice’s figures and each case’s.'],
    rule: ['狭い画面では数字の列が先に幅を取り、ケース名が残りを使う。', 'On a narrow phone the numbers take their width first, and the case’s name the rest.'],
    where: ['random'],
    variants: { normal: '標準', 'wide-values': '長い数字', empty: '空' },
    pairs: true,
    wide: true,
  },
  'drill-bars': {
    group: 'records', name: ['ドリルの棒グラフ', 'Drill bars'],
    code: ['DrillBars', 'Swatch', 'DrillTimeline'], ui: ['DrillBars', 'DrillTimeline'], file: 'src/components/drills/DrillBars.tsx',
    use: ['1 問ごとの結果を並べる。1 回の手の流れは線で見せる。', 'Each question’s result side by side; one attempt’s moves on a line.'],
    where: ['auf', 'reps', 'slots'],
    variants: { bars: '棒', timeline: '1 回の流れ' },
    pairs: true,
    wide: true,
  },
} as const satisfies Record<string, CatalogPart>;

export type PartId = keyof typeof PARTS;
export type VariantId<P extends PartId> = keyof (typeof PARTS)[P]['variants'] & string;
export const PART_IDS = Object.keys(PARTS) as PartId[];

/** What a part's variants draw, one for each. */
export type Specimens<G extends GroupId, Node> = {
  [P in PartId as (typeof PARTS)[P]['group'] extends G ? P : never]: { [V in VariantId<P>]: Node };
};

/**
 * Shared components (used by two files or more, or in ui.tsx) with no entry,
 * and why. Checked by scripts/verify-catalog.mts, which also fails for one
 * listed here that has an entry or is gone.
 */
export const NOT_SHOWN: Readonly<Record<string, string>> = {
  // No look of their own.
  CaseMorph: 'moves a case’s picture from its card to its page, drawing nothing',
  SolveScale: 'tells the parts in it to take a large window’s sizes, drawing nothing',
  StripPortal: 'puts its children in iPhone Duo’s side strip; what it holds is icon-group',
  WithSupportEmail: 'puts the support address in a sentence as a link; its look is link',
  CubeStatusText: 'the smart cube’s state in words, for a setting-row’s second line; its looks are loader and link',
  TOUCH_TARGET: 'how far around a control a finger is taken, not seen; the rule is in height',
  TOUCH_AFTER_GAP: 'as TOUCH_TARGET, for a control beside another',
  TOUCH_BEFORE_END: 'as TOUCH_TARGET, for a row’s last control',
  // Classes a part shown elsewhere is made with.
  FLOATING: 'the surface of what opens over the page: info’s open bubble has it',
  HEADER_LINK: 'a link of the header’s to another screen; seen in header’s case and timer',
  PLAY_BUTTON: 'the round play button of steps',
  GROUP_ROW: 'a setting-row pressed as a whole: a menu’s rows, as the Share dialog’s',
  RECORD_ROW: 'the row of record-row and of a session’s attempts',
  NEIGHBOUR_LINK: 'the links of neighbours',
  answerClass: 'a quiz’s answer, on the drills’ screens only; as tall as height’s row',
  // Whole screens, or most of one: their parts are the entries.
  SolveFrame: 'the frame of a drill on a smart cube alone, and of a round’s end',
  PracticeScreens: 'a random or a case’s practice, a whole screen',
  LastLayerRandomTrainer: 'OLL’s and PLL’s random practice, a whole screen',
  CaseDetail: 'a case’s whole page: figure, algorithm-row, neighbours',
  TimerFrame: 'the frame of the timer’s and result’s whole screen',
  PracticeResultPage: 'a practice attempt’s whole page: figures, moves, timeline',
  DrillTimer: 'a drill’s whole screen up to its result; its button is timer-button',
  SolveResult: 'a whole result: judged-time, figures, stages, timeline',
  // Drawn only where they are.
  EmptyLabel: 'reads the list’s own chosen label; NoCases, in guide, has the same look',
  CaseLabelDialog: 'opens from label-menu’s and picking-bar’s specimens',
  ListHeaderActions: 'goes into the page’s own header; seen in header’s list',
  MarkSolvedButton: 'only with a smart cube connected: a secondary button or a link',
  ResultRows: 'the rows of a result: judged-time, figures, button; only in the timer’s frame',
  ResultDigits: 'sets the size of judged-time in a result’s row, drawing nothing of its own',
  SampleSwitch: 'developer mode’s own, beside a title while it is on',
  // Developers’ reports.
  Change: 'a report’s own figure, on /reports only',
  BreakdownBars: 'a report’s own chart, on /reports only',
  FunnelBands: 'a report’s own chart, on /reports only',
};
