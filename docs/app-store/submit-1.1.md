# CFOP Trainer 1.1 (ビルド 8) の提出の手順

**Released.** 1.1 (build 8) was uploaded on 2026-12-29 at 09:51, submitted at 11:14, approved on 2026-12-30 at 03:11 and live at 03:17 (JST). The steps below are kept as they were followed, for the next release.

1.0 (ビルド 7) は 2026-12-28 に公開された。この文書は、その次の 1.1 (ビルド 8) を提出するときに、Xcode と App Store Connect でする作業をまとめたもの。App Store Connect への入力はスクリプトがする。オーナーが手でするのは、動画のリンクを決めること、「アプリのプライバシー」の答え、最後の確認と提出。リポジトリ側の準備は、プライバシーポリシーも含めて、すべて `main` に入っている。

## 先に決めること

- 審査メモに入れるスマートキューブの動画のリンク。1.0 の審査で求められた。1.0 の動画をそのまま使うか、1.1 の画面で撮り直すか。画面が大きく変わったので、撮り直すほうが安全
- App Store の画像は 1.1 の画面で 9 言語ぶん作ってある。提出までに見た目がまた変わったら、もう一度作り直すか ([promo.md](promo.md))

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

## App Store Connect に入れる

バージョンの作成、7 言語の追加、9 言語の文と 162 枚の画像、審査メモ、年齢制限指定の新しい 2 つの質問、ビルドの選択、公開の方法は、スクリプトがまとめて入れる。しくみと、これからのリリースでの使い方は [app-store-connect.md](app-store-connect.md)。

1. `~/.appstoreconnect/cfop-trainer.env` に、動画のリンクを 1 行足す。このファイルはリポジトリの外にあり、リンクは画面にも出ない。

   ```sh
   APP_REVIEW_VIDEO_URL=<動画のリンク>
   ```

2. 何が変わるかを見る。ここでは何も変わらない。

   ```sh
   cd ~/src/github.com/gactocat/cfop-trainer
   mise exec node@24 -- npm run store:connect
   ```

   画像の作られた日時も出るので、使いたい画像かどうかを確かめる。入れるのは `~/Library/Caches/cfop-trainer-private/store-promo/final` の、アプリの画面がダークの 162 枚。隣の `light` は画面がライトの前の版で、使わない。

3. 入れる。途中で止まったら、同じコマンドをもう一度実行する。残りだけをする。

   ```sh
   mise exec node@24 -- npm run store:connect -- --apply
   ```

4. 終わると、App Store Connect から読み直した結果が言語ごとの表で出る。すべて `ok` で、最後に「Everything of 1.1 (8) is as in the files.」と出ればよい。`DIFFERS` の行は、ファイルのとおりになっていないもの。
   - ビルドがまだ届いていないか処理中のときは、`build` だけが `DIFFERS` になる。処理が終わってから、もう一度実行する
   - 名前がほかのアプリに使われていて入らないときは、その言語の `name.txt` を英語と同じ `CFOP Trainer: Cube Practice` にして、もう一度実行する

スクリプトは審査へ提出しない。1.0、価格、配信する国と地域 (中国本土は除いたまま)、審査用アカウント、連絡先には触れない。

### 提出の前に見るところ

[App Store Connect の CFOP Trainer](https://appstoreconnect.apple.com/apps/6814041928/distribution) で 1.1 のページを開く。

1. 右上で言語を切り替え、文と、3 つの欄に 6 枚ずつの画像があることを見る。
2. 「ビルド」に 1.1 (8) があることを見る。
3. 「App Review に関する情報」に、審査用アカウントの「ユーザ名」と「パスワード」、連絡先があることを見る。そのアカウントで https://cfop.app にログインできることも確かめておく。
4. 「メモ」の 1 行目の動画のリンクを開き、再生できることを見る。

### 手で入れるとき

スクリプトが使えないときだけ。

1. 左のサイドバーの「iOS アプリ」の横の追加ボタン (+) で `1.1` を作る。1.0 の内容が写される。
2. 右上の言語名のメニューの「ローカライズされていない」から、下の表の 7 言語を足す。スペイン語は「メキシコ」、フランス語は「カナダ」の付かないほうを選ぶ。
3. 言語ごとに `docs/app-store/metadata/<フォルダ>/` の文を貼り、`~/Library/Caches/cfop-trainer-private/store-promo/final/<フォルダ>/` の画像を入れて「保存」。欄に残っている画像は先に消す。英語と日本語も、「概要」と「このバージョンの新機能」と画像を替える。
4. 左のサイドバーの「アプリ情報」で、足した言語の「名前」と「サブタイトル」を貼る。「アプリのプライバシー」の「プライバシーポリシー」の「編集」で、足した言語の URL を入れる。
5. 「ビルド」で 1.1 (8) を選ぶ。
6. 「App Review に関する情報」の「メモ」を [review-notes.txt](review-notes.txt) に替え、1 行目の `<動画のリンク>` を差し替える。4,000 バイトまで。
7. 「このバージョンを自動でリリースする」を選び、段階的リリースは使わない。
8. 左のサイドバーの「アプリ情報」の「年齢制限指定」の「編集」で、2026 年 11 月に増えた 2 つの質問、位置情報の共有 (Shared Location) と出会い・交際 (Dating and Relationships) に「いいえ」と答える。ほかの答えは変えない。4+ のままになる。

| App Store Connect での名前 | フォルダ |
| --- | --- |
| ドイツ語 | `de-DE` |
| スペイン語 (メキシコ) | `es-MX` |
| フランス語 | `fr-FR` |
| ベトナム語 | `vi` |
| タイ語 | `th` |
| 中国語 (簡体字) | `zh-Hans` |
| 中国語 (繁体字) | `zh-Hant` |

| 欄 | ファイル |
| --- | --- |
| プロモーション用テキスト | `promotional_text.txt` |
| 概要 | `description.txt` |
| このバージョンの新機能 | `release_notes.txt` |
| キーワード | `keywords.txt` |
| サポート URL | `support_url.txt` |
| 名前 | `name.txt` |
| サブタイトル | `subtitle.txt` |
| プライバシーポリシー URL | `privacy_url.txt` |
| Dynamic Island 搭載 iPhone (中型ディスプレイ) | `iphone-63/01.png` から `06.png` |
| iPhone Duo | `iphone-duo-inner/01.png` から `06.png` |
| iPad 13 インチ | `ipad-13/01.png` から `06.png` |

## アプリのプライバシー

ここは API がないので、手で入れる。左のサイドバーの「アプリのプライバシー」を開く。ここの答えは、公開するとすぐに App Store のページに出るので、審査へ提出する直前に変える。1.0 が出ている間も、1.0 より広い内容を書くことになるだけで、誤りにはならない。

「データタイプ」の横の「編集」を押し、次の 3 つを足して「保存」する。

| データタイプ | 分類 | 使用目的 | ユーザの識別情報への紐付け | トラッキング |
| --- | --- | --- | --- | --- |
| クラッシュデータ | 診断 | アプリの機能 | なし | なし |
| アプリ内の操作 | 使用状況データ | アナリティクス | なし | なし |
| ゲームプレイコンテンツ | ユーザーコンテンツ | アプリの機能 | なし | なし |

すでにある「その他の診断データ」を開き、使用目的に「アナリティクス」を足す (「アプリの機能」と、紐付け「あり」はそのまま)。ほかの答え (メールアドレス、ユーザー ID、その他のユーザーコンテンツ、カスタマーサポート、その他のデータタイプ) は変えない。Google と Apple のログインを足しても変わらない。アプリが受け取るのはメールアドレスと、そのサービスでのアカウントの識別子だけなので、「名前」や「写真またはビデオ」は選ばない。それぞれの理由は [1.1-privacy.md](1.1-privacy.md)。

最後に「公開」を押す。プライバシーポリシーの URL は、足した 7 言語のぶんをスクリプトが入れてあるので、変えない。

## 提出する

1. バージョン 1.1 のページで「審査用に追加」を押す。
2. 「提出物の下書き」の内容を見て「審査へ提出」を押す。
3. 状態が「審査待ち」になったことを見る。

審査の間は、審査用アカウントを変えず、Supabase のプロジェクトが動いていること (Paused でないこと) をときどき見る。

## After the release

Done on 2026-12-30, once the store's pages for Japan and the US showed 1.1: before that the website would have sent people to 1.0 and told of an update nobody could get. What went to `main`:

1. `latestVersion` is `"1.1"` in `public/app-config.json`; `minimumVersion` stays `"1.0"`. 1.0 cannot tell of an update, so only 1.1 and later ever do ([updates.md](updates.md)).
2. The MAC address guide shows the way through the app (`IOS_APP_RELEASED`).
3. The message for browsers on iPhone and iPad no longer names four GAN models: 1.1 connects the cubes the website does.
4. Safari's banner on iPhone and iPad, and the App Store badge at the end of the top page ([website.md](website.md)).
