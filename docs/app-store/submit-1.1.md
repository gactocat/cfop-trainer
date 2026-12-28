# CFOP Trainer 1.1 (ビルド 8) の提出の手順

1.0 (ビルド 7) は 2026-12-28 に公開された。この文書は、その次の 1.1 (ビルド 8) を提出するときに、オーナーが Xcode と App Store Connect でする作業をまとめたもの。リポジトリ側の準備は `main` に入っている。ブランチ `gactocat/ios-1.1` に残してあるのは、プライバシーポリシーのコミットだけ (下の「プライバシーポリシーを main へ入れる」)。

## 先に決めること

- 審査メモに入れるスマートキューブの動画のリンク。1.0 の審査で求められた。1.0 の動画をそのまま使うか、1.1 の画面で撮り直すか。画面が大きく変わったので、撮り直すほうが安全
- App Store の画像は 1.1 の画面で 9 言語ぶん作ってある。提出までに見た目がまた変わったら、もう一度作り直すか (下の「スクリーンショット」)
- 公開の方法。1.0 と同じ「自動でリリース」で、段階的リリースなしを勧める (使う人がまだ少なく、1.0 の人に早く届くため)

## ビルドに入れる値を足す

アーカイブを作るのは、いつもの `~/src/github.com/gactocat/cfop-trainer`。そこの `.env.local` には Supabase の 2 つの値しかないので、次の 5 行を足す。値はコミットしない。

```sh
NEXT_PUBLIC_POSTHOG_KEY=<PostHog のプロジェクトの API キー。phc_ で始まる>
NEXT_PUBLIC_INQUIRY_FORM=1
NEXT_PUBLIC_AUTH_GOOGLE=1
NEXT_PUBLIC_AUTH_APPLE=1
NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID=939541951899-tg6n39822p8u5pr55k147q9lj6pin4rh.apps.googleusercontent.com
```

- `NEXT_PUBLIC_POSTHOG_KEY` は、Vercel の cfop-trainer の「Settings」→「Environment Variables」にある同じ名前の値と同じもの。PostHog では「Settings」→「Project」の「Project API key」。ないと、アプリのエラーが届かない
- `NEXT_PUBLIC_INQUIRY_FORM=1` がないと、アプリに問い合わせフォームが出ない
- 下の 3 行で、Google と Apple のログインのボタンが出る。クライアント ID は秘密の値ではない

## プライバシーポリシーを main へ入れる

`gactocat/ios-1.1` には `docs(privacy): what the iOS app sends from 1.1 on, in every language` だけを残してある。`main` に入れると、数分で cfop.app のプライバシーポリシーが変わるので、提出する日に入れる。

1. `gactocat/ios-1.1` を最新の `main` に載せ直す。
2. ポリシーの日付 (`src/i18n/messages.<言語>.ts` の `privacy.intro`、9 言語) を、その日の日付にする。
3. `main` に入れて push し、https://cfop.app/privacy の日付が変わったことを見る。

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
2. 「Signing & Capabilities」の「Team」が、いつものチームになっていて、「Sign in with Apple」が並んでいることを見る。プロビジョニングプロファイルのエラーが出たら「Try Again」を押す。`No Accounts` と出たら、「Xcode」→「Settings」→「Accounts」の左下の「+」から Apple Developer のアカウントでサインインする。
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

### 言語を追加する

掲載情報は、英語と日本語に 7 言語を足す。文は `docs/app-store/metadata/<ロケール>/` にある。

| App Store Connect での名前 | フォルダ | 表示される主な国と地域 |
| --- | --- | --- |
| ドイツ語 | `de-DE` | ドイツ、オーストリア、スイス |
| スペイン語 (メキシコ) | `es-MX` | 中南米の国々、アメリカ |
| フランス語 | `fr-FR` | フランス、ベルギー、スイス、アフリカの国々、アメリカ |
| ベトナム語 | `vi` | ベトナム、アメリカ |
| タイ語 | `th` | タイ |
| 中国語 (簡体字) | `zh-Hans` | シンガポール、アメリカ (中国本土では配信していない) |
| 中国語 (繁体字) | `zh-Hant` | 台湾、香港、マカオ、アメリカ |

- スペイン語は「メキシコ」を選ぶ。Apple の[一覧](https://developer.apple.com/jp/help/app-store-connect/reference/app-information/app-store-localizations)では、「スペイン語 (スペイン)」が使われるのはスペインだけで、ほかのスペイン語の国とアメリカは「スペイン語 (メキシコ)」になっている。スペインの人にもスペイン語で見せたいときは、「スペイン語 (スペイン)」も足して同じ文を貼る。どちらでも通じる言葉で書いてあるが、「competencias」「promedios」「Agrega」は中南米の言い方
- フランス語は「フランス語」を選ぶ。「フランス語 (カナダ)」が使われるのはカナダだけ

1.1 のページで、言語ごとに次をする。

1. 右上の言語名 (「英語 (アメリカ)」) を押し、メニューを「ローカライズされていない」まで下へ送る。
2. 足す言語にカーソルを合わせ、右に出る追加ボタン (+) を押す。
3. 次の表のとおりに貼り、右上の「保存」を押す。

| 欄 | ファイル |
| --- | --- |
| プロモーション用テキスト | `promotional_text.txt` |
| 概要 | `description.txt` |
| このバージョンの新機能 | `release_notes.txt` |
| キーワード | `keywords.txt` |
| サポート URL | `support_url.txt` (その言語のページ) |

7 言語を足し終えたら、左のサイドバーの「アプリ情報」を開く。足した言語はここにも自動で入っている。右上で言語を切り替えて、それぞれに次を貼り、「保存」を押す。

| 欄 | ファイル |
| --- | --- |
| 名前 | `name.txt` |
| サブタイトル | `subtitle.txt` |

次に、左のサイドバーの「アプリのプライバシー」を開き、「プライバシーポリシー」の横の「編集」を押す。足した 7 言語それぞれのプライバシーポリシー URL に `privacy_url.txt` (その言語のページ) を入れて「保存」。英語と日本語の URL は変えない。URL の変更は 1.1 の公開と一緒に反映される。

- 名前がほかのアプリに使われていて保存できないときは、英語と同じ `CFOP Trainer: Cube Practice` のままにする
- 足したばかりの言語には、「概要」と「キーワード」のほかは英語 (プライマリ言語) の内容が入っている。すべて置き換える
- 文を直したら `node scripts/verify-store-listing.mts` で、文字数と使わない言葉を確かめる

### 英語と日本語を差し替える

右上で「英語 (アメリカ)」と「日本語」に切り替え、`en-US` と `ja` の `release_notes.txt` を「このバージョンの新機能」に、`description.txt` を「概要」に貼る。1.0 の「概要」は GAN の 4 機種と 2 言語だけと書いているので、必ず替える。「キーワード」「プロモーション用テキスト」「サポート URL」はそのままでよい。

### スクリーンショット

見出しと説明を付けた画像が、9 言語 × 3 機種 × 6 枚で 162 枚ある。公開のリポジトリには入れず、この Mac の次のフォルダに置いてある。

```text
~/Library/Caches/cfop-trainer-private/store-promo/final/<言語>/<機種>/01.png 〜 06.png
```

Finder では「移動」→「フォルダへ移動」に `~/Library/Caches/cfop-trainer-private/store-promo/final` を貼ると開く。

1.1 のページの右上で言語を選び、その言語のフォルダの画像を入れる。

| App Store Connect での言語 | フォルダ |
| --- | --- |
| 英語 (アメリカ) | `final/en-US` |
| 日本語 | `final/ja` |
| ドイツ語 | `final/de-DE` |
| スペイン語 (メキシコ) | `final/es-MX` |
| フランス語 | `final/fr-FR` |
| ベトナム語 | `final/vi` |
| タイ語 | `final/th` |
| 中国語 (簡体字) | `final/zh-Hans` |
| 中国語 (繁体字) | `final/zh-Hant` |

言語ごとに、次の 3 つの欄に 6 枚ずつ入れる。

| App Store Connect の欄 | 大きさ | フォルダ |
| --- | --- | --- |
| Dynamic Island 搭載 iPhone (中型ディスプレイ) | 1206 × 2622 | `<言語>/iphone-63` |
| iPhone Duo | 2007 × 2853 | `<言語>/iphone-duo-inner` |
| iPad 13 インチ | 2064 × 2752 | `<言語>/ipad-13` |

1. 英語と日本語では、欄にある 1.0 の画像をすべて消す。足した 7 言語の欄に英語の画像が出ているときも、専用の画像に替える。
2. フォルダの 6 枚を選んで、欄へドラッグする。
3. 左から `01`、`02`、…、`06` の順に並んでいることを見る。違うときはドラッグで並べ替える。検索結果に出るのは最初の 3 枚。
4. 3 つの欄が終わったら、右上の「保存」を押してから次の言語へ移る。

| 画像 | 見出し (日本語) | 見せるもの |
| --- | --- | --- |
| `01.png` | スマートキューブで自動計測・分析 | スマートキューブで計ったソルブの結果 |
| `02.png` | どこが遅いか、ひと目でわかる | 同じソルブの再生と、段階の表 |
| `03.png` | 上達が、数字で見える | 統計。自己ベストと練習量、iPad ではグラフも |
| `04.png` | アルゴリズムを 3D で覚える | T Perm の手順を 3D キューブで途中まで回したところ |
| `05.png` | ランダム出題で認識を鍛える | PLL のランダム練習 |
| `06.png` | 全ケースを、自分のペースで | ラベルとベストの付いた PLL の一覧 |

キューブのメーカーの名前は画像に入れていない (理由は [promo.md](promo.md))。

提出までに見た目がまた変わったら、次のコマンドで 162 枚を作り直し、枚数と大きさと文字のはみ出しまで確かめる。ストアに出すビルドと同じ `.env.local` が要る。同じフォルダに上書きするので、入れる場所は変わらない。

```bash
npm run store:images -- --out ~/Library/Caches/cfop-trainer-private/store-promo
```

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

最後に「公開」を押す。プライバシーポリシーの URL は、上の「言語を追加する」で足した 7 言語のほかは変わらない。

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
