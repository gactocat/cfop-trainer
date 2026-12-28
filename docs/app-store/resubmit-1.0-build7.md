# CFOP Trainer 1.0 (ビルド 7) の再提出の手順

1.0 (ビルド 6) は 2026-10-03 に Guideline 2.3 で却下された。1.0 はまだ公開されていないので、同じ 1.0 にビルド 7 を入れて再提出する。リポジトリ側の準備 (ビルド番号、掲載情報、審査メモ、返信の文案、スクリーンショット) は済んでいる。ここに書くのは、山田さんが Xcode と App Store Connect でする作業。

## 前に確かめること

1. Supabase のダッシュボードで、プロジェクトが動いている (Paused でない) ことを確かめる。Vercel の cfop-trainer の Cron Jobs で `/api/supabase-keepalive` が最近も成功していることも見る。
2. Authentication → Rate Limits のメール送信の上限 (30 通/時) を、審査の間だけ引き上げておくとよい。
3. 審査用アカウントで、実機の今のアプリか Web (https://cfop.app) からサインインできることを確かめる。パスワードはこの文書にもリポジトリにも書かない。

## アーカイブを作る

ターミナルで、リポジトリの main を最新にしてから実行する。

```sh
git switch main
git pull
mise exec node@24 -- npm ci
mise exec node@24 -- npm run ios:sync
mise exec node@24 -- npm run ios:open
```

`ios:sync` は iOS 用の静的書き出しを作ってネイティブのプロジェクトに写す。Supabase の公開の値 (`.env.local`) がないとアカウントが使えないビルドになるので、`.env.local` があることを先に確かめる。Web の `npm run build` と同時に動かさない。

Xcode が開いたら:

1. 左のナビゲーターで「App」プロジェクト →「App」ターゲット →「General」を開き、「Version」が 1.0、「Build」が 7 になっていることを確かめる。
2. 「Signing & Capabilities」で、Team がいつものチームになっていることを確かめる。
3. 上のツールバーの実行先 (デバイスの選択) で「Any iOS Device (arm64)」を選ぶ。
4. メニューの「Product」→「Scheme」→「Edit Scheme...」で「Archive」の「Build Configuration」が「Release」になっていることを確かめ、「Close」。
5. メニューの「Product」→「Archive」。終わると Organizer が開く。

## アップロードする

Organizer の「Archives」で、いま作った CFOP Trainer 1.0 (7) を選ぶ。

1. 「Validate App」を押す。配布方法は「App Store Connect」、署名は「Automatically manage signing」のまま「Validate」。「App "CFOP Trainer" successfully passed all validation checks」と出たら「Done」。
2. 「Distribute App」を押し、「App Store Connect」を選んで「Distribute」(画面によっては「Upload」を選んで「Next」)。署名は自動のまま進め、最後に「Upload」。
3. 「App "CFOP Trainer" successfully uploaded」と出たら「Done」。処理が終わると Apple からメールが届く (数分から 1 時間ほど)。

## App Store Connect で差し替える

[App Store Connect の CFOP Trainer](https://appstoreconnect.apple.com/apps/6814041928/distribution) を開く。却下された「iOS アプリ 1.0」を選ぶ (状態は「却下済み」または「デベロッパによる却下」)。

### ビルド

「ビルド」の欄で、今のビルド 6 の横の削除 (−) を押してから「ビルドを追加」を押し、1.0 (7) を選んで「完了」。暗号の質問が出た場合は、Info.plist の `ITSAppUsesNonExemptEncryption = false` が読まれているはずなので、通常は出ない。出たら「暗号化の使用」の質問に、下の「暗号の質問」のとおりに答える。

### 掲載情報 (英語と日本語の両方)

右上の言語の切り替えで「英語 (米国)」と「日本語」を順に開き、それぞれ次の欄に `docs/app-store/metadata/<言語>/` のファイルの中身を貼る。英語は `en-US`、日本語は `ja`。

- 「プロモーション用テキスト」: `promotional_text.txt`
- 「概要」: `description.txt`
- 「キーワード」: `keywords.txt`
- 「サポート URL」: `support_url.txt` (`https://cfop.app/support`)
- 「マーケティング URL」: 空のままでよい

「サブタイトル」は「App 情報」のページ (左の「一般」→「App 情報」) にある。言語ごとに `subtitle.txt` を貼り、「保存」。

「プライバシーポリシー URL」は「App のプライバシー」のページ (左の「一般」→「App のプライバシー」) の「プライバシーポリシー」の欄にある。「編集」を押し、言語ごとに `privacy_url.txt` (`https://cfop.app/privacy`) を入れて「保存」。

1.0 は最初の版なので「このバージョンの新機能」の欄はない。

### スクリーンショット

バージョンのページの「プレビューとスクリーンショット」で、言語ごとに今の画像を消してから、次のフォルダの 5 枚を `01` から順にドラッグする。

| App Store Connect の欄 | フォルダ |
| --- | --- |
| Dynamic Island 搭載 iPhone (中型ディスプレイ) | `docs/app-store/screenshots/<言語>/iphone-63/` |
| iPhone Duo | `docs/app-store/screenshots/<言語>/iphone-duo-inner/` (内側の画面、2007 × 2853) |
| iPad 13 インチディスプレイ | `docs/app-store/screenshots/<言語>/ipad-13/` |
| iPhone 6.9 インチ ディスプレイ | 今の App Store Connect には欄がないので不要 |

`<言語>` は英語が `en-US`、日本語が `ja`。iPhone Duo の欄は外側の画面の大きさ (1398 × 2034) も受け付けるので、内側の画像が通らないときや外側で見せたいときは `iphone-duo-outer/` の 5 枚を代わりに使う。内側と外側を混ぜずに、どちらか 5 枚にする。Apple Watch の欄は使わない。

### App Review に関する情報

同じページの下の「App Review に関する情報」で:

1. 「サインインが必要です」にチェックが入っていることを確かめ、「ユーザ名」と「パスワード」に審査用アカウントを入れる (今の値のままでよい)。
2. 「メモ」に `docs/app-store/review-notes.txt` (1.0 のときのものは `git show d9544922:docs/app-store/review-notes.txt`) の中身をそのまま貼る (前のメモは消す)。
3. 連絡先 (名前、電話番号、メール) が今も正しいかを見る。

ページ右上の「保存」を押す。

### App のプライバシー

左の「App のプライバシー」は変えなくてよい (README の「App Privacy and encryption review」)。

### 暗号の質問

Info.plist に `ITSAppUsesNonExemptEncryption = false` があるので、通常は聞かれない。聞かれた場合は、アプリは OS の HTTPS のほかに、スマートキューブの通信を読むためだけに AES を使う。キューブの練習が主な機能で、暗号はそれを支えるだけなので、輸出規制の対象外 (免除) と考えている。答えは山田さんの判断で。

## App Review に返信して再提出する

1. 左の「App Review」を開き、却下の「iOS での送信」を開く。
2. メッセージの下の「App Review に返信」を押し、`docs/app-store/review-reply-1.0-build7.md` の枠の中を貼って「送信」。
3. 同じページの右上の「App Review に再提出」を押す。確認の画面が出たら内容を見て送る。
4. 状態が「審査待ち」になったことを確かめる。

## 審査の間

- 審査用アカウントを変えたり消したりしない。
- Supabase が休止していないことを、ときどきダッシュボードで見る。
- 結果が来たら、`docs/app-store/README.md` に日付と結果を書き足す。
