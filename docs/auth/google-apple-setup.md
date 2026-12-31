# Google と Apple でのログインの設定

CFOP Trainer のアカウントに「Google でログイン」と「Apple でサインイン」を足すための設定の手順です。ボタンは環境変数で出す / 出さないを切り替えます。cfop.app では 2026-12-28 に出しました。アプリでは 1.1 から出ます。

秘密の値 (Google のクライアントシークレット、Apple の鍵 `.p8` の中身、そこから作るシークレット) は、リポジトリ、チャット、ログに書かないでください。入れる場所は、Google Cloud Console、Supabase のダッシュボード、Supabase の Edge Function の Secrets だけです。

## 仕組みの要約

- Web (cfop.app) の Apple: Supabase の `signInWithOAuth` で Apple のページへ移り、Supabase の callback を通って `https://cfop.app/account` に戻ります。
- 戻ったあとの `/account`: トップページにアカウントのダイアログを重ねた画面です。ログインが済んでダイアログが閉じると (自分で閉じたときも)、アドレスはその場でトップページのもの (`/`、日本語なら `/ja`) に変わります。読み込み直しても、ダイアログはもう開きません。タブの名前は、はじめからトップページと同じ「CFOP Trainer」です。
- Web (cfop.app) の Google: Supabase を通らず、Google のページから `https://cfop.app/auth/google` に直接戻ります (2026-12-28 から)。`NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID` で決まります。くわしくは「Google の戻り先を cfop.app にする」を見てください。
- iOS アプリ: アプリの中でサインインし、受け取った ID トークンを Supabase の `signInWithIdToken` に渡します。
  - Apple は iOS の Sign in with Apple のシート (AuthenticationServices) を使います。
  - Google は、Google のログインページを iOS の認証用のブラウザ (ASWebAuthenticationSession) で開きます。アプリ用の OAuth クライアント (iOS) を使い、Supabase の画面は通りません。
  - プラグインは足していません。どちらも `ios/App/App/NativeBridge.swift` に書いてあります。
- 同じメールアドレスのアカウント: Supabase が同じユーザーにつなぎます (自動のリンク)。今の記録と設定はそのまま使えます。くわしくは「確かめておくこと」を見てください。
- アカウントの削除: パスワードのないアカウントは、もう一度 Google / Apple でログインして確認します。Apple のアカウントは、削除のときに Apple のトークンを取り消し (revoke) ます。取り消しは Edge Function `delete-account` が行い、Apple の鍵が要ります。

この手順で使う決まった値です。

| 名前 | 値 |
| ---- | -- |
| Supabase のプロジェクト | `lwlsbgcksljmonggtiex` |
| Supabase の callback URL (Apple だけに登録する) | `https://lwlsbgcksljmonggtiex.supabase.co/auth/v1/callback` |
| アプリの Bundle ID | `com.gactocat.cfoptrainer` |
| Apple の Team ID | `Q666D35RRW` (Xcode のプロジェクトにあるもの) |
| Web 用の Services ID (これから作る) | `com.gactocat.cfoptrainer.signin` |

## Google Cloud Console

[Google Cloud Console](https://console.cloud.google.com/) で行います。

1. 画面上のプロジェクトの選択から「新しいプロジェクト」を押し、名前を `CFOP Trainer` にして「作成」を押します。以下はこのプロジェクトを選んだ状態で行います。
2. 左のメニューの「Google Auth Platform」(または「API とサービス」→「OAuth 同意画面」) を開き、「開始」を押します。
   - アプリ名: `CFOP Trainer`
   - ユーザー サポートメール: gactocat@gmail.com
   - 対象: 「外部」
   - 連絡先メールアドレス: gactocat@gmail.com
   - ポリシーに同意して「作成」を押します。
3. 「ブランディング」を開き、次を入れて「保存」を押します。
   - アプリのホームページ: `https://cfop.app`
   - プライバシー ポリシーのリンク: `https://cfop.app/privacy`
   - 利用規約のリンク: 空でかまいません
   - 承認済みドメイン: `cfop.app` だけ。Supabase のドメイン (`lwlsbgcksljmonggtiex.supabase.co`) は入れません。理由は「ブランドの確認」にあります。
4. 「データアクセス」を開き、「スコープを追加または削除」で `openid`、`.../auth/userinfo.email`、`.../auth/userinfo.profile` を選んで「更新」→「保存」を押します。どれも審査の要らないスコープです。
5. 「対象」を開き、「公開ステータス」が「テスト中」なら「アプリを公開」を押して「本番環境」にします。テスト中のままだと、テストユーザーに入れた人しかログインできません。
6. 「クライアント」を開き、「クライアントを作成」で Web 用を作ります。
   - アプリケーションの種類: 「ウェブ アプリケーション」
   - 名前: `CFOP Trainer Web (Supabase)` (人には見えない、管理用の名前です)
   - 承認済みの JavaScript 生成元: `https://cfop.app`
   - 承認済みのリダイレクト URI: 次の 2 つだけ。Supabase の callback は入れません。理由は「ブランドの確認」にあります。
     - `https://cfop.app/auth/google`
     - `http://localhost:3000/auth/google`
   - 「作成」を押し、表示された「クライアント ID」と「クライアント シークレット」を、次の Supabase の手順で使います。シークレットはそこにだけ貼ります。シークレットの全体が見られるのは作ったときだけです。控えずに閉じたときは、クライアントを開いて「シークレットを追加」(Add Secret) で新しいものを作り、それを使います。
7. もう一度「クライアントを作成」で iOS 用を作ります。
   - アプリケーションの種類: 「iOS」
   - 名前: `CFOP Trainer iOS`
   - バンドル ID: `com.gactocat.cfoptrainer`
   - チーム ID: `Q666D35RRW`
   - 「作成」を押し、「クライアント ID」(`….apps.googleusercontent.com`) を控えます。iOS のクライアントにシークレットはありません。

### ブランドの確認

Google にブランドを確認してもらうと、Google のログインページに `「CFOP Trainer」に移動` とアプリの名前が出ます。確認していないと、名前ではなく戻り先のドメインが出ます。2026-12-28 に確認が済み、公開しました。

1. 「承認済みドメイン」が `cfop.app` だけで、Web のクライアントの「承認済みのリダイレクト URI」に Supabase の callback がないことを確かめます。
2. 「Google Auth Platform」→「ブランディング」を開き、「Verify Branding」を押します。
3. 確認が通ったら、7 日以内に「Publish branding」を押します。押すまで、ログインページの表示は変わりません。
4. cfop.app の「Google でログイン」を押し、Google のページに `「CFOP Trainer」に移動` と出ることを見ます。

ブランドが確認済みの間は、次を守ってください。

- Supabase の callback と `lwlsbgcksljmonggtiex.supabase.co` を戻さないでください。Google は、承認済みドメインのすべてについて持ち主の確認を求めます。リダイレクト URI のドメインも、承認済みドメインに入っている必要があります。Supabase のドメインは私たちのものではないので、確認できません。
- 「ブランディング」の内容 (アプリ名、ロゴ、リンク、承認済みドメイン) を変えると、もう一度確認が要ります。1 からやり直してください。

callback を外したので、Supabase を通る Google のログインは、Google の「400 redirect_uri_mismatch」のページで止まります。Apple は Google の設定と関係なく、今も Supabase の callback を使います。

## Apple Developer

[Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) で行います。

1. App ID に Sign in with Apple を付けます。
   1. 「Identifiers」で `com.gactocat.cfoptrainer` を開きます。
   2. 「Capabilities」の一覧で「Sign In with Apple」にチェックを入れます。右の「Edit」は「Enable as a primary App ID」のままにします。
   3. 「Save」を押し、確認のダイアログで「Confirm」を押します。
2. Web 用の Services ID を作ります。
   1. 見出しの「Identifiers」のすぐ横の「+」を押し、「Services IDs」を選んで「Continue」を押します。
   2. Description: `CFOP Trainer Web`、Identifier: `com.gactocat.cfoptrainer.signin` を入れて「Continue」→「Register」を押します。
   3. 一覧の右上のメニュー「App IDs」を「Services IDs」に切り替えます (はじめは App ID しか出ません)。今の Services ID を開き、「Sign In with Apple」にチェックを入れて「Configure」を押します。
   4. Primary App ID: `com.gactocat.cfoptrainer` を選びます。
   5. Domains and Subdomains: `lwlsbgcksljmonggtiex.supabase.co`
   6. Return URLs: `https://lwlsbgcksljmonggtiex.supabase.co/auth/v1/callback`
   7. 「Next」→「Done」→「Continue」→「Save」を押します。
3. Sign in with Apple の鍵を作ります。
   1. 「Keys」の「+」を押します。
   2. Key Name: `CFOP Trainer Sign in with Apple`。「Sign in with Apple」にチェックを入れて「Configure」を押し、Primary App ID に `com.gactocat.cfoptrainer` を選んで「Save」を押します。
   3. 「Continue」→「Register」を押し、「Download」で `AuthKey_<Key ID>.p8` を保存します。ダウンロードは一度しかできません。パスワード管理アプリなど安全な場所にしまい、リポジトリのフォルダには置かないでください。
   4. 画面の「Key ID」(10 文字) を控えます。
4. (任意) 「メールを非公開」を選んだ人にもメールを届けたいときは、「Services」→「Sign in with Apple for Email Communication」の「Configure」で、送信元のドメイン `auth.cfop.app` とアドレス `noreply@auth.cfop.app` を登録し、Resend の DNS の設定に合わせて SPF を通します。今のアプリが送るメールは登録の確認とパスワードの再設定だけで、Apple でログインする人には送らないので、なくても動きます。

## Apple の Web 用のシークレットを作る

Supabase の Apple の設定には、`.p8` で署名した JWT (Secret Key) が要ります。Apple の決まりで有効期限は最大 6 か月です。期限が切れると Web の Apple のログインだけが止まります (アプリのログインは止まりません)。カレンダーに 5 か月後の予定を入れて、作り直してください。

リポジトリのフォルダで次を実行します。シークレットは画面に出ず、クリップボードに入ります。

```sh
mise exec node@24 -- node scripts/apple-client-secret.mjs ~/<保存した場所>/AuthKey_<Key ID>.p8 Q666D35RRW <Key ID> com.gactocat.cfoptrainer.signin
```

## Supabase のダッシュボード

[プロジェクトのダッシュボード](https://supabase.com/dashboard/project/lwlsbgcksljmonggtiex) で行います。

1. 「Authentication」→「Sign In / Providers」(「Providers」) を開きます。
2. 「Google」を開き、次を入れて「Save」を押します。
   - Enable Sign in with Google: オン
   - Client IDs: Web のクライアント ID と iOS のクライアント ID を、Web を先にしてカンマでつなぎます。例: `<Web のクライアント ID>,<iOS のクライアント ID>`
   - Client Secret (for OAuth): Web のクライアントのシークレット
   - Skip nonce checks: オフのまま (アプリも、cfop.app に直接戻る Web も nonce を渡します)
   - Allow users without an email: オフのまま
3. 「Apple」を開き、次を入れて「Save」を押します。
   - Enable Sign in with Apple: オン
   - Client IDs: `com.gactocat.cfoptrainer.signin,com.gactocat.cfoptrainer` (Services ID を先に)
   - Secret Key (for OAuth): 上で作ってクリップボードに入れたシークレットを貼ります
   - Allow users without an email: オフのまま
4. 「Authentication」→「URL Configuration」を開き、「Redirect URLs」に次があることを確かめ、ないものを「Add URL」で足して「Save URLs」を押します。今のメールのリンクと同じ URL なので、多くはもうあります。
   - `https://cfop.app/account`
   - `http://localhost:3000/account`
   - `cfoptrainer://auth/callback` (アプリ。メールのリンク用で、今回のログインでは使いません)
   - プレビュー: `https://cfop-trainer-*-gactocats-projects.vercel.app/**`
5. 「Edge Functions」→「Secrets」(「Edge Function Secrets」) を開き、削除のときの Apple のトークンの取り消しに使う値を足して「Save」を押します。
   - `APPLE_TEAM_ID`: `Q666D35RRW`
   - `APPLE_KEY_ID`: 鍵の Key ID
   - `APPLE_SERVICES_ID`: `com.gactocat.cfoptrainer.signin`
   - `APPLE_PRIVATE_KEY`: `.p8` ファイルの中身をそのまま (`-----BEGIN PRIVATE KEY-----` から `-----END PRIVATE KEY-----` まで、改行も含めて)
   - `APPLE_BUNDLE_ID` は `com.gactocat.cfoptrainer` が既定なので要りません。
6. 新しい `delete-account` を出します。リポジトリのフォルダで次を実行します。1 行目は Supabase へのログインで、このパソコンで一度しておけば次からは要りません。

   ```sh
   npx supabase@latest login
   npx supabase@latest functions deploy delete-account --project-ref lwlsbgcksljmonggtiex --use-api
   ```

## Android

Android のアプリは、端末の Google アカウントのシート (Credential Manager) で受け取った ID トークンを Supabase に渡します。トークンは Web のクライアント ID 宛てなので、アプリに入れるのは Web のクライアント ID だけです。Apple でのログインはまだありません。

1. Google Cloud Console の「クライアントを作成」で、アプリケーションの種類「Android」のクライアントを、アプリに署名する鍵ごとに作ります。同じプロジェクトに作ってください。
   - パッケージ名: `com.gactocat.cfoptrainer`
   - SHA-1 証明書フィンガープリント: 1 つは Google Play の「アプリ署名鍵」のもの (Play Console の「アプリ署名鍵の証明書」)、もう 1 つはアップロード鍵のもの (同じ画面の「アップロード鍵の証明書」)
2. できたクライアント ID は、アプリには入れません。Supabase の「Client IDs」は、先頭が Web の ID ならそのままで動きます。
3. ビルドの値は GitHub の Variables に入れます ([docs/android.md](../android.md))。

## Vercel

[cfop-trainer の Settings → Environment Variables](https://vercel.com/gactocats-projects/cfop-trainer/settings/environment-variables) で行います。

| Key | Value | Environments |
| --- | ----- | ------------ |
| `NEXT_PUBLIC_AUTH_GOOGLE` | `1` | Production と Preview |
| `NEXT_PUBLIC_AUTH_APPLE` | `1` | Production と Preview |

足したあと、「Deployments」で最新の Production の「…」→「Redeploy」を押します。`NEXT_PUBLIC_` の値はビルドのときに埋め込まれるので、出し直すまで変わりません。ボタンを消すときは、値を消すか `0` にして出し直します。Google と Apple は別々に出せます。

## Google の戻り先を cfop.app にする

cfop.app では 2026-12-28 にオンにしました。Google から cfop.app に直接戻り、受け取った ID トークンをページから Supabase に渡します (`signInWithIdToken`。iOS アプリと同じ方法です)。前は Supabase を通っていて、Google のページに `lwlsbgcksljmonggtiex.supabase.co` と出て、知らない人には不安に見えました。今は `「CFOP Trainer」に移動` と出ます。

この方法になるのは、次の 2 つがそろったときです。そろっていれば、Google のログインも、削除の前のもう一度のログインも、Supabase の callback を通ることはありません。

- 環境変数 `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID` に Web のクライアント ID が入っている。
- 開いているページが `https://cfop.app` か `http://localhost:3000` (戻り先を Google に登録した所)。

そろわない所 (プレビューや `cfop-trainer-ten.vercel.app` の URL、値のないローカル) では、コードは Supabase を通る方法を使います。callback を Google に登録していない今は、そこでの Google のログインは「400 redirect_uri_mismatch」で止まります。Google のログインを試すときは、値を入れたローカルの `http://localhost:3000` を使ってください。

オンにする手順です。

1. Google Cloud Console の Web のクライアントに、「承認済みのリダイレクト URI」の `https://cfop.app/auth/google` と `http://localhost:3000/auth/google` があることを確かめます。
2. Supabase の Google の「Client IDs」に Web のクライアント ID があり、「Skip nonce checks」がオフであることを確かめます。
3. [Vercel の Environment Variables](https://vercel.com/gactocats-projects/cfop-trainer/settings/environment-variables) に、Key `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID`、Value に Web のクライアント ID (`….apps.googleusercontent.com`)、Environments は Production で足します。クライアント ID は秘密の値ではありません。
4. 「Deployments」で最新の Production の「…」→「Redeploy」を押します。

Supabase を通る前の方法に戻すときは、次の順に行います。コードの変更は要りません。順番を変えると、その間 Google でログインできなくなります。

1. Google の「ブランディング」の「承認済みドメイン」に `lwlsbgcksljmonggtiex.supabase.co` を足します。`supabase.co` だけでは、誰でもサブドメインを持てるドメイン (Public Suffix List に載っている) なので断られます。ブランドの確認は外れ、Google のページにはアプリの名前ではなくドメインが出るようになります。
2. Web のクライアントの「承認済みのリダイレクト URI」に `https://lwlsbgcksljmonggtiex.supabase.co/auth/v1/callback` を足します。
3. Vercel の `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID` を消して、出し直します。

オンの間にログインを始めた人も、オフのあとの `/auth/google` で終えられます。

安全のための決まりです。変えるときは `scripts/verify-google-sign-in.mts` を通してください。

- ID トークンは戻った URL の `#` の後ろに入ります。`<head>` のスクリプト (`src/lib/google-return.ts`) が、URL を読むどのスクリプトよりも先に URL から取り除きます。送る先は Supabase だけです。
- `state` と nonce は毎回作る乱数で、そのタブの sessionStorage に置き、10 分で切れ、一度しか使えません。`state` が合わないと、Supabase には何も送りません。Google には nonce の SHA-256 を、Supabase には元の値を渡します。
- sessionStorage に書けないブラウザーでは確かめようがないので、Google へは移らず、アカウントの画面に「ログインできませんでした」と出します。ボタンはもう一度押せます。
- 戻ってから失敗したときは、どの場合も `/account` で「ログインできませんでした」と出ます。ダイアログを閉じると、アドレスはトップページのものに変わります。接続がなくてページが開けないときは、Service Worker がトップページを開いて同じことを伝えます。

同じ人が同じアカウントになる理由: Supabase の Auth は、どちらの方法でも Google の ID トークンを同じように読み、同じ処理 (`createAccountFromExternalIdentity`) でユーザーを決めます。まず Google の利用者 ID (`sub`) で探し、なければ確認済みのメールアドレスが同じユーザーにつなぎます。セッションに残るログインの方法 (`oauth`) と時刻も同じなので、削除の前の確認も同じように通ります。

## iOS アプリと Xcode

1. リポジトリのフォルダの `.env.local` (Git に入りません) に次を足します。

   ```sh
   NEXT_PUBLIC_AUTH_GOOGLE=1
   NEXT_PUBLIC_AUTH_APPLE=1
   NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID=<iOS のクライアント ID>
   ```

   iOS のクライアント ID は秘密の値ではありません (アプリの中に入ります)。アプリでは、Apple が出ているときだけ Google を出します (App Store の審査ガイドライン 4.8)。
2. `npm run ios:sync` を実行し、`npm run ios:open` で Xcode を開きます。
3. 左のナビゲーターで「App」プロジェクト →「TARGETS」の「App」→「Signing & Capabilities」を開きます。
4. 「Sign in with Apple」が並んでいることを見ます。`App/App.entitlements` と `project.pbxproj` に入っているので、「+ Capability」で足す必要はありません。
5. URL スキームは足さなくてかまいません。Google の戻り先 (`com.googleusercontent.apps.…:/oauth2redirect`) は ASWebAuthenticationSession が受け取り、メールのリンクの `cfoptrainer://` はもう登録してあります。
6. 実機で動かすときは、Xcode の自動署名がプロビジョニングプロファイルを作り直します。「Xcode」→「Settings」→「Accounts」に Apple Developer のアカウントが入っている必要があります。入っていないと `No Accounts` というエラーになります。「Signing & Capabilities」にエラーが出たら、「Try Again」を押します。

## 確かめる

設定が終わったら、次の順に確かめます。

1. Web: cfop.app の「設定」→「アカウント」に 2 つのボタンが出ること。
2. Web: 「Google でログイン」を押し、Google のアカウントを選ぶと cfop.app に戻り、ダイアログが閉じてログインした状態になること。そのあと読み込み直しても、ダイアログが開かないこと。「Apple でサインイン」も同じ。
   - Google のページに `「CFOP Trainer」に移動` と出ること。
3. Web: 今のメールとパスワードのアカウントと同じアドレスの Google でログインすると、同じ記録と設定が見えること (同じアカウント)。
4. アプリ: 実機で「Apple でサインイン」を押すと Apple のシートが出て、Face ID などで続けるとログインすること。「Google でログイン」は「"CFOP Trainer" がサインインのために "google.com" を使用しようとしています」の確認のあと Google のページが開き、選ぶとアプリに戻ってログインすること。
5. 削除: 使い捨ての Apple のアカウント (「メールを非公開」を選んだもの) と Google のアカウントで、「アカウントを削除」→ もう一度ログイン →「アカウントを完全に削除」で消えること。Apple のほうは、iPhone の「設定」→ 自分の名前 →「サインインとセキュリティ」→「Apple でサインイン」から CFOP Trainer が消えること (トークンの取り消し)。Supabase の「Edge Functions」→「delete-account」→「Logs」に `apple_revoke_failed` が出ていないこと。
6. ログアウト: どちらのアカウントでも「ログアウト」でゲストに戻ること。

## 確かめておくこと

- 同じメールアドレス: Supabase は、Google / Apple のメールアドレスと同じアドレスのユーザーがいれば、そのユーザーに Google / Apple をつなぎます。ID が同じなので、記録と設定はそのままです。ただし、メールとパスワードで登録して確認メールをまだ開いていないユーザーの場合、Supabase は乗っ取りを防ぐためにその未確認のパスワードの登録を外し、Google / Apple のほうだけを残します。その人は以後 Google / Apple でログインします (パスワードを使いたいときは「パスワード再設定」で設定し直せます)。
- 一度 Google / Apple でログインした人も、同じアドレスのパスワードでログインできます (パスワードを持っている場合)。
- Apple の「メールを非公開」: Supabase には `…@privaterelay.appleid.com` のアドレスが入り、アカウントの画面にもそのアドレスが出ます。本当のアドレスとは違うので、同じ人がメールとパスワードで作ったアカウントとはつながらず、別のアカウントになります。
- 削除: Google / Apple のアカウント (パスワードのないもの) は、10 分以内にもう一度ログインしたことを Edge Function が確かめてから消します。Apple のアカウントは、Apple のトークンを取り消してから消します。取り消しが失敗しても、アカウントは消します (失敗はログに残ります)。
- 名前: アプリの Apple のログインはメールアドレスだけを求め、名前は受け取りません。Google と Web の Apple は、Supabase が名前 (Google はプロフィール画像も) をユーザーの情報に入れることがあります。アプリでは使いません。プライバシーポリシーにはこのとおり書いてあります。

## App Store の審査メモ

Google と Apple のログインを含む審査メモは、[review-notes.txt](../app-store/review-notes.txt) にあります。
