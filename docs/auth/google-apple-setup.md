# Google と Apple でのログインの設定

CFOP Trainer のアカウントに「Google でログイン」と「Apple でサインイン」を足すための設定の手順です。コードはできていて、ボタンは環境変数で出す / 出さないを切り替えます。この手順の設定が終わるまでは、cfop.app にもアプリにもボタンは出ません。

秘密の値 (Google のクライアントシークレット、Apple の鍵 `.p8` の中身、そこから作るシークレット) は、リポジトリ、チャット、ログに書かないでください。入れる場所は、Google Cloud Console、Supabase のダッシュボード、Supabase の Edge Function の Secrets だけです。

## 仕組みの要約

- Web (cfop.app): Supabase の `signInWithOAuth` で Google / Apple のページへ移り、Supabase の callback を通って `https://cfop.app/account` に戻ります。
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
| Supabase の callback URL | `https://lwlsbgcksljmonggtiex.supabase.co/auth/v1/callback` |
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
   - 承認済みドメイン: `cfop.app` と `lwlsbgcksljmonggtiex.supabase.co`。`supabase.co` は誰でもサブドメインを持てるドメイン (Public Suffix List に載っている) なので、そのままでは「最上位のプライベート ドメイン」ではないと断られます。プロジェクトのサブドメインまで入れます。
4. 「データアクセス」を開き、「スコープを追加または削除」で `openid`、`.../auth/userinfo.email`、`.../auth/userinfo.profile` を選んで「更新」→「保存」を押します。どれも審査の要らないスコープです。
5. 「対象」を開き、「公開ステータス」が「テスト中」なら「アプリを公開」を押して「本番環境」にします。テスト中のままだと、テストユーザーに入れた人しかログインできません。
6. 「クライアント」を開き、「クライアントを作成」で Web 用を作ります。
   - アプリケーションの種類: 「ウェブ アプリケーション」
   - 名前: `CFOP Trainer Web (Supabase)`
   - 承認済みの JavaScript 生成元: `https://cfop.app`
   - 承認済みのリダイレクト URI: `https://lwlsbgcksljmonggtiex.supabase.co/auth/v1/callback`
   - 「作成」を押し、表示された「クライアント ID」と「クライアント シークレット」を、次の Supabase の手順で使います。シークレットはそこにだけ貼ります。
7. もう一度「クライアントを作成」で iOS 用を作ります。
   - アプリケーションの種類: 「iOS」
   - 名前: `CFOP Trainer iOS`
   - バンドル ID: `com.gactocat.cfoptrainer`
   - チーム ID: `Q666D35RRW`
   - 「作成」を押し、「クライアント ID」(`….apps.googleusercontent.com`) を控えます。iOS のクライアントにシークレットはありません。

## Apple Developer

[Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) で行います。

1. App ID に Sign in with Apple を付けます。
   1. 「Identifiers」で `com.gactocat.cfoptrainer` を開きます。
   2. 「Capabilities」の一覧で「Sign In with Apple」にチェックを入れます。右の「Edit」は「Enable as a primary App ID」のままにします。
   3. 「Save」を押し、確認のダイアログで「Confirm」を押します。
2. Web 用の Services ID を作ります。
   1. 「Identifiers」の「+」を押し、「Services IDs」を選んで「Continue」を押します。
   2. Description: `CFOP Trainer Web`、Identifier: `com.gactocat.cfoptrainer.signin` を入れて「Continue」→「Register」を押します。
   3. 一覧から今の Services ID を開き、「Sign In with Apple」にチェックを入れて「Configure」を押します。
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
   - Skip nonce checks: オフのまま (アプリは nonce を渡します)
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
6. 新しい `delete-account` を出します。リポジトリのフォルダで次を実行します (今のものと同じ手順です)。

   ```sh
   npx supabase@latest functions deploy delete-account --project-ref lwlsbgcksljmonggtiex --use-api
   ```

## Vercel

[cfop-trainer の Settings → Environment Variables](https://vercel.com/gactocats-projects/cfop-trainer/settings/environment-variables) で行います。

| Key | Value | Environments |
| --- | ----- | ------------ |
| `NEXT_PUBLIC_AUTH_GOOGLE` | `1` | Production と Preview |
| `NEXT_PUBLIC_AUTH_APPLE` | `1` | Production と Preview |

足したあと、「Deployments」で最新の Production の「…」→「Redeploy」を押します。`NEXT_PUBLIC_` の値はビルドのときに埋め込まれるので、出し直すまで変わりません。ボタンを消すときは、値を消すか `0` にして出し直します。Google と Apple は別々に出せます。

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
4. 左上の「+ Capability」を押し、「Sign in with Apple」をダブルクリックで足します。`App/App.entitlements` ができ、ビルドの設定に入ります。この 2 つの変更 (`App.entitlements` と `project.pbxproj`) はコミットしてください。秘密の値は入っていません。
5. URL スキームは足さなくてかまいません。Google の戻り先 (`com.googleusercontent.apps.…:/oauth2redirect`) は ASWebAuthenticationSession が受け取り、メールのリンクの `cfoptrainer://` はもう登録してあります。
6. 実機で動かすときは、Xcode の自動署名がプロビジョニングプロファイルを作り直します。「Signing & Capabilities」にエラーが出たら、「Try Again」を押します。

## 確かめる

設定が終わったら、次の順に確かめます。

1. Web: cfop.app の「設定」→「アカウント」に 2 つのボタンが出ること。
2. Web: 「Google でログイン」を押し、Google のアカウントを選ぶと cfop.app に戻り、ダイアログが閉じてログインした状態になること。「Apple でサインイン」も同じ。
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

## App Store の審査メモ (案)

Sign in with Apple を入れたビルドを出すときに、審査メモ (`docs/app-store/review-notes.txt`) のアカウントの節に足す文の案です。

```text
■ Google と Apple でサインインする
アカウントの画面 (「Settings」→「Account」) の上に「Sign in with Google」と「Sign in with Apple」のボタンがあります。メールアドレスとパスワードのフォームはその下にそのまま残っています。
- 「Sign in with Apple」は iOS の Sign in with Apple のシートを使います。メールアドレスだけを求め、「メールを非公開」も選べます。名前は求めません。
- 「Sign in with Google」は Google のログインページを ASWebAuthenticationSession で開きます。
- どちらも初めてのときはアカウントが作られ、メールとパスワードの登録と同じく「Start using your account」の画面になります。

■ Sign in with Apple のアカウントを削除する
サインインした状態で「Settings」→「Account」→「Delete account」を押します。パスワードのないアカウントでは「To confirm, sign in again with Apple.」と出るので、「Sign in with Apple」でもう一度サインインし、「Permanently delete account」を押します。認証のアカウントとサーバーのデータを削除し、あわせて Sign in with Apple の REST API でトークンを取り消します (revoke)。Google のアカウントも同じ手順で、Google でもう一度サインインして削除します。
```
