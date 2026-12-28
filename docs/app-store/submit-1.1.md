# CFOP Trainer 1.1 (ビルド 8) の提出の手順

1.0 (ビルド 7) は 2026-12-28 に公開された。この文書は、その次の 1.1 (ビルド 8) を提出するときに、オーナーが Xcode と App Store Connect でする作業をまとめたもの。リポジトリ側の準備は `main` に入っている。ブランチ `gactocat/ios-1.1` に残してあるのは、プライバシーポリシーと、Sign in with Apple の capability の 2 つのコミットだけ (下の「ブランチの 2 つを main へ入れる」)。

## 先に決めること

- 審査メモに入れるスマートキューブの動画のリンク。1.0 の審査で求められた。1.0 の動画をそのまま使うか、1.1 の画面で撮り直すか。画面が大きく変わったので、撮り直すほうが安全
- スクリーンショットを撮り直してから出すか (下の「スクリーンショット」)
- App Store の掲載情報を英語と日本語のほかにも用意するか。アプリの中は 9 言語になったが、掲載は 2 言語のままでも提出できる。後の版で足してもよい
- 公開の方法。1.0 と同じ「自動でリリース」で、段階的リリースなしを勧める (使う人がまだ少なく、1.0 の人に早く届くため)

## ビルドに入れる値を足す

アーカイブを作るのは、いつもの `~/src/github.com/gactocat/cfop-trainer`。そこの `.env.local` には Supabase の 2 つの値しかないので、ブランチの 2 つを `main` に入れたあとで次の 5 行を足す。値はコミットしない。

```sh
NEXT_PUBLIC_POSTHOG_KEY=<PostHog のプロジェクトの API キー。phc_ で始まる>
NEXT_PUBLIC_INQUIRY_FORM=1
NEXT_PUBLIC_AUTH_GOOGLE=1
NEXT_PUBLIC_AUTH_APPLE=1
NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID=939541951899-tg6n39822p8u5pr55k147q9lj6pin4rh.apps.googleusercontent.com
```

- `NEXT_PUBLIC_POSTHOG_KEY` は、Vercel の cfop-trainer の「Settings」→「Environment Variables」にある同じ名前の値と同じもの。PostHog では「Settings」→「Project」の「Project API key」。ないと、アプリのエラーが届かない
- `NEXT_PUBLIC_INQUIRY_FORM=1` がないと、アプリに問い合わせフォームが出ない
- 下の 3 行で、Google と Apple のログインのボタンが出る。クライアント ID は秘密の値ではない。`main` に Sign in with Apple の capability が入る前に足すと、Apple のボタンが動かないビルドになる

## ブランチの 2 つを main へ入れる

`gactocat/ios-1.1` に残してある 2 つは、次の理由で `main` に入れていない。

- `docs(privacy): what the iOS app sends from 1.1 on, in every language`: `main` に入れると、数分で cfop.app のプライバシーポリシーが変わる。提出する日に入れる
- `feat(ios): add the Sign in with Apple capability`: この Mac の Xcode に Apple Developer のアカウントが入るまでは、プロファイルを作り直せず、`main` から iPhone に入れる開発用のビルドが止まる。入ったあとなら、提出する日より前に入れてもよい

提出する日に次の順で入れる。

1. Xcode のメニューの「Xcode」→「Settings」→「Accounts」に、Apple Developer のアカウントが入っていることを見る。2026-12-28 の時点では入っていない。なければ左下の「+」からサインインする。
2. `gactocat/ios-1.1` を最新の `main` に載せ直す。
3. ポリシーの日付 (`src/i18n/messages.<言語>.ts` の `privacy.intro`、9 言語) を、その日の日付にする。
4. `main` に入れて push し、https://cfop.app/privacy の日付が変わったことを見る。

## アーカイブを作る

ターミナルで実行する。Web の `npm run build` と同時に動かさない。

```sh
cd ~/src/github.com/gactocat/cfop-trainer
git switch main
git pull
mise exec node@24 -- npm ci
mise exec node@24 -- npm run ios:sync
mise exec node@24 -- node scripts/verify-ios-release.mts
mise exec node@24 -- npm run ios:open
```

`ios:open` は Web のファイルを作り直さないので、`ios:sync` を必ず先に実行する。`verify-ios-release.mts` は、App Store に出すビルドに必要な値が入っていて、機械学習のモデルやカメラのコードが入っていないことを確かめる。最後に `verify-ios-release: ok` と出なければ、アーカイブを作らない。

Xcode が開いたら:

1. 左のナビゲーターの「App」プロジェクト →「App」ターゲット →「General」で、「Version」が 1.1、「Build」が 8 になっていることを見る。
2. 「Signing & Capabilities」の「Team」が、いつものチームになっていて、「Sign in with Apple」が並んでいることを見る。プロビジョニングプロファイルのエラーが出たら「Try Again」を押す。
3. 上のツールバーの実行先で「Any iOS Device (arm64)」を選ぶ。
4. メニューの「Product」→「Archive」。終わると Organizer が開く。

## 実機で確かめる

シミュレータには Bluetooth がないので、スマートキューブだけは実機でしか確かめられない。アップロードの前に、Xcode から自分の iPhone に入れて見る。実行先に iPhone を選び、メニューの「Product」→「Run」。App Store から入れた 1.0 の上に入れると、記録が残ることも一緒に確かめられる。

1. 1.0 で付けた記録とスターが残っている。
2. スマートキューブがつながり、ソルブを 1 回計れる。MAC アドレスが画面に出る。
3. ソルブの結果の「Share」で画像を「画像を保存」すると、写真への追加の許可が求められ、許可すると保存される。
4. 「設定」→「アカウント」の「Apple でサインイン」と「Google でログイン」で、それぞれログインできる。
5. 使い捨ての Apple と Google のアカウントで、アカウントを削除できる。Apple のほうは、iPhone の「設定」→ 自分の名前 →「サインインとセキュリティ」→「Apple でサインイン」から CFOP Trainer が消える。

ログインの確かめ方の詳しい順番は、[Google と Apple の設定](../auth/google-apple-setup.md) の「確かめる」にある。

## アップロードする

Organizer の「Archives」で、CFOP Trainer 1.1 (8) を選ぶ。

1. 「Validate App」を押し、「App Store Connect」、自動の署名のまま「Validate」。通ったら「Done」。
2. 「Distribute App」を押し、「App Store Connect」を選んで「Distribute」。
3. アップロードが終わったら「Done」。処理が終わると Apple からメールが届く (数分から 1 時間ほど)。

## App Store Connect で新しいバージョンを作る

[App Store Connect の CFOP Trainer](https://appstoreconnect.apple.com/apps/6814041928/distribution) を開く。

1. 左のサイドバーの「iOS アプリ」の横の追加ボタン (+) を押す。
2. 「新規バージョン」の画面で `1.1` と入れて「作成」。
3. 1.0 の掲載情報、スクリーンショット、審査メモが写されたページが開く。

### このバージョンの新機能

右上の言語の切り替えで、「日本語」と「英語 (アメリカ)」にそれぞれ貼る。

日本語:

```text
・GAN (Gen2、Gen3)、MoYu、QiYi、Giiker、GoCube のスマートキューブも接続できるようになりました。キューブの MAC アドレスも確認できます。
・Google と Apple でログインできるようになりました。
・統計の画面を追加しました。ao10000 までの平均、上達、段階ごとのタイムを見られます。
・ソルブの結果を作り直しました。3D キューブでの再生、段階ごとの最短手順、最近のソルブとの比較がわかります。
・ソルブを画像やリンクで共有できます。
・ケースに「練習中」「習得済み」や自分のラベルを付けて、そのケースだけを練習できます。
・ランダム練習のタイムも、ケースごとの記録に残ります。
・ログイン中も、オフラインで練習できます。
・ドイツ語、スペイン語、フランス語、ベトナム語、タイ語、簡体字中国語、繁体字中国語に対応しました。
・アプリから問い合わせを送れます。
・iPhone や iPad のキーボードで入力したアルゴリズムを再生、練習できない問題を直しました。
・デザインを全体に見直し、動作を安定させました。
```

英語:

```text
• Connect more smart cubes: GAN Gen2 and Gen3, MoYu, QiYi, Giiker and GoCube. The app also shows your cube's MAC address.
• Sign in with Google or Apple.
• New Stats page: averages up to ao10000, your progress, and your time for each stage.
• Solve results, redone: replay the solve on a 3D cube, see the fewest moves for a stage, and compare it with your recent solves.
• Share a solve as an image or a link.
• Label cases Learning or Learned, or with labels of your own, and practice just those.
• Times from random practice are now saved with each case.
• Practice offline while signed in.
• Now also in German, Spanish, French, Vietnamese, Thai, and Simplified and Traditional Chinese.
• Send us a message from the app.
• Fixed: algorithms typed on an iPhone or iPad keyboard could not be played or practiced.
• A refreshed design and many fixes.
```

### 概要

言語ごとに、`docs/app-store/metadata/<言語>/description.txt` の中身に差し替える (英語は `en-US`、日本語は `ja`)。1.0 の文は GAN の 4 機種と 2 言語だけと書いているので、必ず替える。「キーワード」「プロモーション用テキスト」「サポート URL」はそのままでよい。

### スクリーンショット

今の 5 枚は、どの大きさも 1.1 で画面が変わったので、すべて差し替える。

| 今の画像 | 変わったところ |
| --- | --- |
| `01-home` | トップページの並び、タイル、設定 |
| `02-pll-list` | ケースの絵、ラベルのメニュー、上の帯 |
| `03-case-3d` | 3D キューブの見た目、ケースのページの並び |
| `04-practice` | 練習の画面とタイマー |
| `05-solve-stages` | 結果の画面 (段階の表、評価、再生) |

欄と大きさは 1.0 と同じ: Dynamic Island 搭載 iPhone (中型ディスプレイ) は 1206 × 2622、iPhone Duo は 2007 × 2853、iPad 13 インチは 2064 × 2752。透明度 (アルファ) のない PNG にする。撮り方と、架空の記録の作り方は [README](README.md#screenshots) にある。

### ビルド

「ビルド」の欄の追加ボタン (+) を押し、1.1 (8) を選んで「完了」。暗号の質問は、`Info.plist` に `ITSAppUsesNonExemptEncryption = false` があるので出ない。

### App Review に関する情報

1. 「サインインが必要です」にチェックが入っていて、審査用アカウントの「ユーザ名」と「パスワード」があることを見る。そのアカウントで https://cfop.app にログインできることも確かめておく。
2. 「メモ」の今の文を消し、次の文を貼る。1 行目の `<動画のリンク>` を必ず差し替える。

「メモ」に入るのは 4,000 バイトまで (日本語は 1 文字 3 バイト)。下の文はそれに収めてあるので、足すときは長さに気を付ける。

```text
■ スマートキューブの動画: <動画のリンク>

CFOP Trainer は、実物の 3x3 キューブで CFOP メソッドを練習するアプリです。アルゴリズム、練習、タイマー、記録は、アカウントなしでオフラインでも使えます。広告、課金はありません。

■ 1.1 の主な変更
Google と Apple でのログイン、対応するスマートキューブの追加、統計、ソルブの結果の作り直しと共有、ケースのラベル、7 言語の追加、問い合わせフォーム。

■ ログイン
トップページの下の「Settings」→「Account」で、審査用アカウントを入力して「Sign in」を押します。「Start using your account」が出たら「Start fresh」を選びます。

■ Google と Apple でのログイン (1.1 で追加)
同じ画面の上に「Sign in with Google」と「Sign in with Apple」があります。
- Apple は iOS の Sign in with Apple のシートを使います。求めるのはメールアドレスだけで、「メールを非公開」も選べます。名前は求めません。
- Google は Google のログインページを ASWebAuthenticationSession で開きます。
- 初めてのときはアカウントが作られます。端末に記録や変えた設定があれば「Start using your account」の画面が出て、なければすぐに使えます。

■ アカウントの作成
同じ画面の「Create account」から作れます。確認メール (noreply@auth.cfop.app) のリンクを、この端末で開くとログインします。届かないときは「Resend email」を押してください。

■ アカウントの削除
ログインして「Settings」→「Account」→「Delete account」を押し、パスワードを入力して「Permanently delete account」を押します。
Google や Apple で作ったアカウントでは、パスワードの代わりに「To confirm, sign in again with Apple.」(または Google) と出ます。同じ方法でもう一度ログインしてから「Permanently delete account」を押します。Apple のトークンも取り消します (revoke)。

■ スマートキューブ (任意)
GAN、MoYu、QiYi、Giiker、GoCube のキューブを Bluetooth で接続し、回転を読み取ってソルブを計ります。Bluetooth の許可は「Settings」→「Smart cube」→「Find cubes」を初めて押したときに求めます。キューブがなければ「No cube was found.」と出ます。キューブがなくても、ほかの機能は画面のタイマーで使えます。

■ 写真
ソルブの結果の「Share」で作った画像を、共有シートの「画像を保存」で保存するときだけ、写真への追加の許可を求めます。写真を読み取ることはなく、カメラも使いません。

■ データ
1.1 から、エラーの内容と、スマートキューブに接続できたかどうかを、個人を特定しない形で送ります。トラッキングはしません。

■ 開発者だけの画面
開発者のアカウントでログインしたときだけ使える、確認用の画面と試作中の練習 (ドリル) があります。ほかのアカウントには表示されず、使えません。
```

### バージョンのリリース

「App Store バージョンのリリース」で「このバージョンを自動でリリースする」を選ぶ。「自動アップデート用の段階的リリース」は、使わない設定のままにする。

ページの右上の「保存」を押す。

## アプリのプライバシー

左のサイドバーの「アプリのプライバシー」を開く。ここの答えは、公開するとすぐに App Store のページに出るので、審査へ提出する直前に変える。1.0 が出ている間も、1.0 より広い内容を書くことになるだけで、誤りにはならない。

「データタイプ」の横の「編集」を押し、次の 3 つを足して「保存」する。

| データタイプ | 分類 | 使用目的 | ユーザの識別情報への紐付け | トラッキング |
| --- | --- | --- | --- | --- |
| クラッシュデータ | 診断 | アプリの機能 | なし | なし |
| アプリ内の操作 | 使用状況データ | アナリティクス | なし | なし |
| ゲームプレイコンテンツ | ユーザーコンテンツ | アプリの機能 | なし | なし |

すでにある「その他の診断データ」を開き、使用目的に「アナリティクス」を足す (「アプリの機能」と、紐付け「あり」はそのまま)。ほかの答え (メールアドレス、ユーザー ID、その他のユーザーコンテンツ、カスタマーサポート、その他のデータタイプ) は変えない。Google と Apple のログインを足しても変わらない。アプリが受け取るのはメールアドレスと、そのサービスでのアカウントの識別子だけなので、「名前」や「写真またはビデオ」は選ばない。それぞれの理由は [1.1-privacy.md](1.1-privacy.md)。

最後に「公開」を押す。プライバシーポリシーの URL は変わらない。

## 提出する

1. バージョン 1.1 のページで「審査用に追加」を押す。
2. 「提出物の下書き」の内容を見て「審査へ提出」を押す。
3. 状態が「審査待ち」になったことを見る。

審査の間は、審査用アカウントを変えず、Supabase のプロジェクトが動いていること (Paused でないこと) をときどき見る。

## 公開されたあと

App Store の日本とアメリカのページが 1.1 になってから、`main` で次を変えて push する。早く変えると、まだ 1.0 しかないページに人を送ってしまう。

1. `public/app-config.json` の `latestVersion` を `"1.1"` にする。`minimumVersion` は `"1.0"` のまま。1.0 には更新を知らせる仕組みがないので、知らせが届くのは 1.1 以降の人だけ ([updates.md](updates.md))。
2. `src/lib/smart-cube/mac-guide.ts` の `IOS_APP_RELEASED` を `true` にする。MAC アドレスの調べ方に、アプリで見る方法が出る。
3. iPhone と iPad のブラウザに出る文 (`src/i18n/messages.<言語>.ts` の `smartCube.unsupported.ios`、9 言語) から、GAN の 4 機種の名前を取る。1.1 は Web と同じキューブにつながる。
4. `README.md` に、提出日、承認日、公開日を書く。
