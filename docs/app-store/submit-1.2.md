# CFOP Trainer 1.2 (ビルド 11) の提出の手順

1.1 (ビルド 8) は 2026-12-30 に公開された。この文書は、新しいタイマーを載せる 1.2 (ビルド 11) の手順をまとめたもの。App Store Connect への入力はスクリプトがする。オーナーが手でするのは、Xcode へのサインイン、TestFlight での確認、「審査へ提出」の 3 つ。「アプリのプライバシー」と年齢制限指定の答えは、1.1 から変えない。

しくみは [app-store-connect.md](app-store-connect.md)、画像は [promo.md](promo.md)、1.1 のときの記録は [submit-1.1.md](submit-1.1.md) にある。

## 順番

タイマーが公開されたら、止まらずに提出の直前まで進む (2026-12-31 のオーナーの決定)。

1. 新しいタイマーが `main` に入り、CI が通る。
2. `main` をこのブランチ (`gactocat/ios-1-2`) に取り込み、「文が合っているかを見る」のとおり比べる。
3. 日本語の 9 枚を試しに撮り、1 枚ずつ原寸で見る。
4. ビルド 1.2 (11) を作り、検査をすべて通して、アップロードする。TestFlight に出る。
5. Apple がビルドを処理している間に、162 枚の画像を作る。
6. CI が動いていないときに、このブランチを `main` に入れる。
7. スクリプトで App Store Connect に入れる。何も変えない実行、`--apply`、もう一度何も変えない実行の順で、最後に残りがないことを見る。
8. オーナーが TestFlight で確かめ、「審査へ提出」を押す。
9. 公開されたら `app-config.json` を変える。

3、4、5 は同じコミットで作る。途中で画面を変えるコミットを取り込んだら、3 からやり直す。TestFlight で直すところが見つかったら、ビルドの番号を 1 つ上げる。

ビルド 9 は 2026-12-31 19:32 にアップロードしたが、審査には出さない。次の直しを 1.2 に入れるため。TestFlight で試すためだけに使う。

- 練習の短いセットアップ (「L U L'」など) が、1 行に収まるのに 2 行に折り返される (`8c19dcaf`)
- 古いブラウザーでは、幅 480 px 以上の画面でタイマーのキューブがとても小さくなる。Chrome 145 で見つかった。iOS 18 の Safari では測っていない (`4ae9f473`)
- iPhone Duo の外側の画面のような低い画面で、スマートキューブで計ったソルブの結果の「共有」が切れる (`0757e062`)
- 手で計った記録を矢印で開くと、3D キューブが出ない (`8d77a62c`)

ビルド 10 は、この 4 つを直して 2026-12-31 21:01 にアップロードした。これも審査には出さない。遅い端末で、開いたばかりのソルブのページにキューブが遅れて出るため、その直しを入れたビルド 11 を出す。

## 文が合っているかを見る

「このバージョンの新機能」は、2026-12-31 に `main` に入った画面 (`57a32f7c`) と合っている。このあと画面を変えて次のどれかと違ってきたら、9 言語の `metadata/<言語>/release_notes.txt` を直し、`node scripts/verify-store-listing.mts` を通す。

- スマートキューブなしでは大きな丸いボタンで開始し、画面のどこを押しても停止する。最初の 1 回は、インスペクションありなら押すとインスペクションが始まり、なしなら長押しして離すと計測が始まる
- 結果が、タイマーと同じ場所に出る
- 3D キューブを、解く前にもドラッグで回せる

## 1.1 から変わったこと

iOS アプリで見えるものだけを、大事な順に並べる。Web だけ、開発者モードだけ、検査だけの変更は入れていない。`ios/` の中のネイティブのコードとライブラリは、1.1 から変わっていない。

1. タイマーが新しくなった。大きな丸いボタンとその周りの輪で計り、結果は同じ場所に出る。4 種類のタイマーとケースの練習のどちらも。
2. タイマーの 3D キューブを、解く前にもドラッグで回せる。計り始める前に元の向きに戻る。
3. 結果の最初の画面に、タイム、Moves、TPS、「次へ」が収まる。1 つ前のソルブへの行はなくなった。
4. 統計に、Cross の手数とタイムのグラフと、F2L、OLL、PLL の平均が増えた。
5. 統計の「ソルブ」が、新しい順か、タイム、手数、TPS の良い順に並び、すべてのソルブの一覧へ続く。Full Solve のヘッダーのボタンは、記録ではなく統計を開く。
6. ランダム練習で、同じケースに直近 10 回と同じセットアップが出ない。
7. アプリを開いて最初の結果が、早く出る。
8. Bluetooth が許可されていないとき、スマートキューブの画面のボタンが「キューブを探す」から「設定を開く」に替わる。許可して戻ると元に戻る。
9. iPad など幅のある画面では、ヘッダーのアイコンの横に「統計」「タイム」などの名前が出る。
10. キーボードのない iPad と iPhone Duo で、「Space」の表示が出ない。
11. キューブを探している間の案内が、最後まで読める。
12. ログイン中にアプリを開いたとき、端末のコピーから先に開く。
13. 小さなもの: サポートの下の「ライセンス」、Google と Apple で作ったアカウントの削除の説明、期限切れのメールのリンクの説明、日本語のトップページの紹介文 (ソルブをタイムに)、統計の「自己ベスト」の見出しと連続日数がなくなったこと。

## スクリプトが入れるもの

2026-12-31 に、何も変えない `npm run store:connect` で、このブランチのファイルと 1.2 の下書きを比べた。`--apply` で変わるのは次の 18 か所 (画像は送るのと置き換えるので 2 回数える)。

| 場所 | 言語 | 変わること |
| --- | --- | --- |
| このバージョンの新機能 | 9 言語 | 下書きには 1.1 の文が入っている。1.2 の 5 行に替わる |
| キーワード | 9 言語 | 名前から外れた検索の言葉が入る (下の表) |
| 概要 | 日本語 | 5 行が替わる (ソルブをタイムに) |
| サブタイトル | 日本語 | 「ソルブ計測」が「タイム計測」になる |
| 画像 01 | 日本語、3 つの端末 | 「タイム計測」と書いた画像に替わる。画像を作り直すと、替わる枚数は増える |
| 審査メモ | | [review-notes.txt](review-notes.txt) の 1.2 の文と、動画のリンク |
| ビルド | | 1.2 (11)。アップロードして処理が終わってから |

名前 (`CFOP Trainer App`)、プロモーション用テキスト、URL、年齢制限指定、公開の方法 (承認されたら自動、段階的リリースなし) は、もうファイルのとおりになっている。

| 言語 | 増えるキーワード | なくなるキーワード |
| --- | --- | --- |
| `en-US` | practice | speedcubing (サブタイトルにある) |
| `ja` | cube, practice | |
| `de-DE` | speedcubing, smart | smart cube (cube は別にある) |
| `es-MX` | speedcubing | mezcla |
| `fr-FR` | speedcubing | mélange |
| `vi` | speedcubing | |
| `th` | สปีดคิวบ์ | ao5 |
| `zh-Hans` | 速拧 | |
| `zh-Hant` | 魔術方塊, 速解 | ao5 |

## App Store の画像

今の画像は 1.1 の画面で作ってある。1.2 と違うのは次のもの。

| 画像 | 画面 | 作り直す言語と端末 | 理由 |
| --- | --- | --- | --- |
| `04` | 手で計ったすぐあとの結果 | 9 言語、3 つの端末 (27 枚) | タイマーと結果が新しい。iPad と iPhone Duo には、もう出ない「Space」も写っている |
| `05` | スマートキューブのソルブの段階。iPad は「統計」の「段階」 | 9 言語、3 つの端末 (27 枚) | 記録のソルブのページも、結果と同じ新しい形になる。iPad ではその下の 3 分の 1 が空くので、画面を替えた |
| `06` | 統計 | 9 言語、3 つの端末 (27 枚) | 「自己ベスト」の見出しと連続日数がなくなり、iPad に写るベスト 5 は「ソルブ」になった |
| `01` | トップページ | 日本語の iPad (1 枚) | 画面の下の紹介文が、前の文 (ソルブの時間) のまま |
| `02` | T Perm | 9 言語の iPad (9 枚)。iPhone Duo も見る | ヘッダーのアイコンの横に名前が出る |
| `03` | PLL の一覧 | なし | 見た目は変わっていない |

91 枚になり、iPhone Duo の `02` も入れると 100 枚なので、162 枚をまとめて作り直すのを勧める。どの画面も同じビルドになり、足りないものも出ない。作る前に、日本語の 9 枚で新しい画面の写り方を見る。

撮影のスクリプトは、新しい配置に合わせてある (`57a32f7c`)。コードで確かめたところ、押す部品はどれも新しい画面にあり、「Space」はどの端末にも写らない。`08-timing` は 3 つの端末ともスクロールなしで「次へ」まで収まる計算で、iPhone Duo だけのスクロールはなくなった。日本語の 9 枚を 2026-12-31 に試し、`02-stages` を 2 か所直した: 名前の隠れた数字の行 (Moves、TPS など) を名前ごと見せるようにし、iPad は「統計」の「段階」にした。

最初に今の画像を残す。`store:images` は `final/` を消してから作る。

```sh
cd <main を取り込んだこのブランチの作業フォルダ>
STORE=~/Library/Caches/cfop-trainer-private/store-promo
IDLE=~/Library/Caches/cfop-trainer-private/bin/wait-idle.sh
cp -R "$STORE/final" "$STORE/final-1.1"

# 日本語の 9 枚で試す (試しのフォルダへ)。続けて枠に入れ、下の端で切れるところも見る
mise exec node@24 -- node --import ./scripts/register-src-alias.mjs scripts/store-screenshots.mts --locale ja --only 02-stages,03-stats,08-timing --out "$STORE/try" --sheets "$STORE/try-sheets" --wait "$IDLE"
mise exec node@24 -- node --import ./scripts/register-src-alias.mjs scripts/store-promo.mts --locale ja --only timing,smart-cube,stats --shots "$STORE/try" --out "$STORE/try-final" --wait "$IDLE"

# 162 枚を作る (勧める方法)
mise exec node@24 -- npm run store:images -- --out "$STORE" --wait "$IDLE"
```

試しの画像で見るところ:

- 枠に入れると、画面の下の端が隠れる。見えるのは上から、iPhone で 2547 px、iPhone Duo で 2825 px、iPad で 2601 px まで。この線が文字の行を切っていないこと。検査 (`verify-store-images.mts`) も見るが、162 枚がそろってからしか動かない
- `02-stages` の iPhone と iPhone Duo: 再生のボタンの下に数字の行が名前ごと出て、段階の表が PLL の行まで入る
- `02-stages` の iPhone: キューブが小さくなりすぎていない
- `02-stages` の iPad: 「統計」の「段階」がヘッダーのすぐ下から始まり、下の端が文字の行を切らない
- `08-timing`: タイム、ao5 と ao12、「+2」「DNF」「次へ」が切れない。iPhone Duo の「次へ」は横の帯に出る
- `03-stats`: 下の端が数字の行を切らない。2026-12-31 の統計の変更 (`bf46aca4`) で、F2L、OLL、PLL の枠の高さが変わった

直すときは、スクロールなら `scripts/store-screenshots.mts`、下の端なら `scripts/store-promo-layout.mts` の `screen` を変える。

変わるものだけにするときは、162 枚の行の代わりに次の 4 行を実行する。

```sh
mise exec node@24 -- node --import ./scripts/register-src-alias.mjs scripts/store-screenshots.mts --locale all --only 02-stages,03-stats,08-timing --out "$STORE/shots" --wait "$IDLE"
mise exec node@24 -- node --import ./scripts/register-src-alias.mjs scripts/store-screenshots.mts --locale all --device ipad-13 --only 04-case --out "$STORE/shots" --wait "$IDLE"
mise exec node@24 -- node --import ./scripts/register-src-alias.mjs scripts/store-screenshots.mts --locale ja --device ipad-13 --only 07-home --out "$STORE/shots" --wait "$IDLE"
mise exec node@24 -- npm run store:images -- --out "$STORE" --keep-shots --wait "$IDLE"
```

かかる時間は、12 月 28 日の実測 (162 枚の画面に 42 分、ビルドに 1 分、画像と検査に 2 分) から。

| すること | 空いている Mac で |
| --- | --- |
| 162 枚をまとめて | 45 分 (12 月 29 日は、ほかの作業と重なって 1 時間) |
| 変わるものだけ | 30 分ほど (実測から計算) |
| 日本語の 9 枚の試し | 5 分ほど (実測から計算) |

終わったら `sheets/` と、`final/` の画像を原寸で見る。

## ビルドを作る

ビルドに入れる値は、1.1 のものが `~/.appstoreconnect/cfop-trainer-build.env.local` に 7 つともある (Supabase の 2 つ、PostHog、問い合わせフォーム、Google と Apple のログインの 3 つ)。画像とビルドを作るフォルダに写す。`.env.local` は Git に入らない。値は表示しない。

```sh
cp ~/.appstoreconnect/cfop-trainer-build.env.local .env.local
```

書き出しには、Xcode にサインインした Apple Developer のアカウントが要る。入っていなければ、オーナーが「Xcode」→「Settings」→「Accounts」の左下の「+」からサインインする (2026-12-31 18:08 に済み。画面のロック中に書き出して外れ、21:20 にもう一度入った)。次のコマンドが 1 以上なら入っている。

```sh
defaults read com.apple.dt.Xcode DVTDeveloperAccountManagerAppleIDLists | grep -c identifier
```

```sh
git switch gactocat/ios-1-2
mise exec node@24 -- npm ci
mise exec node@24 -- npm run ios:sync
mise exec node@24 -- node scripts/verify-ios-release.mts
```

最後に `verify-ios-release: ok` と出なければ、先へ進まない。アーカイブは [コマンドで作る](app-store-connect.md#the-build-from-the-command-line) か、`npm run ios:open` で Xcode を開いて [1.1 と同じ手順](submit-1.1.md#アーカイブを作る) で作る。「Version」は 1.2、「Build」は 10。

書き出したファイルは、`xcrun altool` の `--validate-app` で確かめてから `--upload-package` で送る。送ると、処理のあとで TestFlight に出る。

## iPhone と iPad で確かめる

「審査へ提出」を押す前に、TestFlight の 1.2 (11) を iPhone と iPad の両方で見る。画像を作る作業は、この確認を待たない。どちらにも App Store の 1.1 が入っていて、記録がある状態から始める。アプリは消さない。消すと、ログインしていないときの記録も消える。

### 1.2 を入れる前 (1.1 で)

1. トップページの「タイマー」の右のグラフのアイコンから「統計」を開き、「概要」の Solves と Best Time の数字を書き留める。
2. 「PLL」を開き、スターを付けたアルゴリズムと、ラベルを付けたケースを 1 つずつ覚えておく。

### 記録が残っている

1. TestFlight アプリの「CFOP Trainer App」で「インストール」を押し、1.1 の上に 1.2 (11) を入れて開く。
2. 「統計」の Solves と Best Time が、書き留めた数字と同じ。
3. 「統計」の「ソルブ」の「すべて見る」で一覧が開き、1.1 のソルブを 1 つ開ける。
4. 「PLL」のスターとラベルが残っている。

### Bluetooth を許可しないとき

1. iPhone の「設定」→「アプリ」→「CFOP Trainer」で「Bluetooth」をオフにする。
2. CFOP Trainer を開き、「設定」の「スマートキューブ」を押す。
3. 「キューブを探す」を押す。前につないだキューブがあれば「<名前> に接続」でもよい。「CFOP Trainer に Bluetooth の使用が許可されていません。」と出て、緑のボタンが「設定を開く」に替わる。
4. 「設定を開く」を押す。iPhone の「設定」の CFOP Trainer のページが開く。
5. 「Bluetooth」をオンにして、CFOP Trainer に戻る。iOS がアプリを開き直したときは、もう一度「スマートキューブ」を押す。
6. 「設定を開く」が消え、「キューブを探す」が戻っている。
7. 「キューブを探す」を押し、キューブを回して起こす。「見つかったキューブ」に出たら「接続」を押し、「接続中」になる。

### 最初の結果

1. アプリを上へスワイプして終わらせ、開き直す。
2. キューブをつないで「Full」を開き、スクランブルを回して 1 回解く。最後の回転のあと、待たずに結果と段階の表が出る。
3. もう一度アプリを終わらせて開き直し、今度はキューブをつながずに 1 回計る。停止のあと、待たずに結果が出る。

### 新しいタイマー: 手で

1. 「Full」を開く。丸いボタンに「タップで開始」と出る。インスペクションが「なし」なら「長押しで開始」と出る。
2. 3D キューブを指でドラッグすると回る。タイマーは始まらない。
3. 丸いボタンを押すとインスペクションが始まり、「長押しで開始」に変わる。
4. 丸いボタンを押し続けると「離すと開始」に変わり、キューブが元の向きに戻る。離すと計測が始まる。
5. 画面のどこかを押すと停止し、同じ場所に結果が出る。押した指を離しても、「+2」「DNF」「次へ」は押されない。
6. 「+2」と「DNF」を押し、もう一度押して戻す。3D キューブを指で回す。「次へ」で新しいスクランブルが出て、キューブの向きも元に戻る。
7. インスペクションを「なし」にする。最初から「長押しで開始」と出て、長押しして離すと計測が始まる。
8. 「PLL」→「ランダム」でも、「長押しで開始」で 2 回計る。
9. iPhone を横にして、丸いボタン、キューブ、「次へ」が切れない。
10. iPad を縦と横の両方で見る。ヘッダーのアイコンの横に「統計」と出る。キーボードがなければ「Space」とはどこにも出ない。

### 新しいタイマー: スマートキューブで

1. キューブをつないで「Full」を開く。輪の中に「スクランブルどおりに回す」と出て、押すボタンはない。
2. 画面の 3D キューブを指で回してから、スクランブルを案内のとおりに回す。終わると「キューブを回して開始」に変わる。「DNF」はまだ出ない。
3. 最初の回転で計測が始まり、「キューブを回して開始」の場所に「DNF」が出る。そろうと停止する。
4. 結果に Moves と TPS、続けて段階の表が出る。再生ボタンでソルブが再生される。
5. 「PLL」→「ランダム」で、セットアップを「あり」にする。「セットアップする」と出て、終わると「キューブを回して開始」に変わる。1 回解くと、結果にアルゴリズムが出る。

### ライセンス

1. トップページの一番下の「サポート」を開き、一番下の「ライセンス」を押す。
2. 一覧が出て、「ライセンス全文」の 1 つを押すと文が開く。戻るとサポートに戻る。

### ログインとログアウト

1. 「設定」の「アカウント」を開き、「Apple でサインイン」でログインする。アカウントの記録が「統計」に出る。
2. 「アカウント」の「ログアウト」を押す。ログインしていないときの記録に戻る。
3. 「Google でログイン」で同じことをする。
4. もう一度ログインし、機内モードでアプリを開き直す。記録が出て、1 回計れる。機内モードを切ると、別の端末でもそのソルブが見える。

音は 1.1 から変わっていない。鳴るのは開発者モードのドリルのメトロノームだけなので、消音モードで確かめることはない。

## App Store Connect に入れる

1. ビルドの処理が終わり、画像がそろい、このブランチが `main` に入っていることを見る。
2. 何が変わるかを見る。上の表と、作り直した画像だけのはず。

   ```sh
   mise exec node@24 -- npm run store:connect
   ```

3. 入れる。最後に「Everything of 1.2 (11) is as in the files.」と出ればよい。`build` だけが `DIFFERS` なら、処理が終わってからもう一度実行する。

   ```sh
   mise exec node@24 -- npm run store:connect -- --apply
   ```

4. もう一度、何も変えない `npm run store:connect` を実行し、変わるものが残っていないことを見る。

動画のリンクは、1.1 のときに `~/.appstoreconnect/cfop-trainer.env` の `APP_REVIEW_VIDEO_URL` に入れたものをそのまま使う。リンクはこのリポジトリに書かない。

### 審査メモ

[review-notes.txt](review-notes.txt) は 1.2 の文にしてある。1.1 から変えたのは、次のところ。

- 動画は 1.1 の画面で撮ったこと、タイマーの画面は描き直したが、キューブのつなぎ方は同じことを 1 文で書いた
- 名前を `CFOP Trainer App` に変えた理由を書いた
- 主な変更を 1.2 のものにした
- Bluetooth を許可しなかったときの「Open Settings」を足した

動画を新しい画面で撮り直したときは、2 行目の文を消す。

### 年齢制限指定

変えない。4+ のまま。1.1 で答えた 2 つの質問も含め、答えていない質問はなかった (2026-12-31)。

### アプリのプライバシー

変えない。1.1 とタイマーが入った `main` (`57a32f7c`) を比べた。

- 送る中身を決める `src/lib/native-error-tracking.ts`、`ios/` (`PrivacyInfo.xcprivacy` も)、ライブラリ (`package-lock.json`)、サーバー (`supabase/`、共有リンク、問い合わせ) に変更はない
- アプリが新しく端末に置くのは、ランダム練習で最近出したセットアップ (`cfop:practice-setups:v1`) だけで、どこにも送らない
- Bluetooth が許可されたかを見直す処理は、何も送らない
- `main` で増えた計測 (Google と Apple でのアカウント作成) は Web サイトだけのもので、アプリには入らない
- プライバシーポリシーの日付は 12 月 30 日になったが、変わったのはその Web サイトの計測の説明だけ

答えと理由は [1.1-privacy.md](1.1-privacy.md) のまま。提出の前に、`main` に入ったタイマーが新しく何かを送っていないかだけ、もう一度見る。

```sh
git diff e6035521..main --stat -- src/lib/native-error-tracking.ts ios package-lock.json supabase src/lib/share-link src/lib/inquiry
```

`ios/App/App.xcodeproj/project.pbxproj` (バージョンの番号) だけが出ればよい。

## 提出する

1. [App Store Connect](https://appstoreconnect.apple.com/apps/6814041928/distribution) の 1.2 のページで、日本語と英語の文と画像、「ビルド」の 1.2 (11)、「メモ」の 1 行目の動画が再生できることを見る。
2. 審査用アカウントで https://cfop.app にログインできることを確かめる。
3. 「審査用に追加」→「審査へ提出」。状態が「審査待ち」になる。

名前について Apple から指摘があったら、`CFOP Trainer 3x3` にする ([README.md](README.md#registration))。

## 公開されたら

`public/app-config.json` は、1.2 が出るまで `latestVersion` を `"1.1"` のままにする。先に上げると、まだ出ていない更新を 1.1 の人に知らせてしまう。

1. 日本とアメリカの両方で 1.2 になったことを見る。

   ```sh
   for c in jp us; do curl -s "https://itunes.apple.com/lookup?id=6814041928&country=$c&t=$(date +%s)" | grep -o '"version":"[^"]*"'; done
   ```

2. `public/app-config.json` の `latestVersion` を `"1.2"` にして `main` に入れる。`minimumVersion` は `"1.0"` のまま。1.1 の人には、更新の案内が 1 度だけ出る ([updates.md](updates.md))。
3. この文書の先頭と [README.md](README.md) に、公開した日時を書く。
