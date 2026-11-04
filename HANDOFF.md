# ひとつずつ。Firebase同期の引き継ぎ

記録日：2026-11-04（日本時間）。**開発版。完成・本番公開済みではない。**

## 作業元と保存状態

- 対象：`bochibochi4646-ux/-hitotsuzutsu-pwa`
- 開始時にGitHub APIと実際のcloneで確認したmain：`dbc3a90937c005a363305cdca0fea0e22b611319`
- 新しいローカルブランチ：`work/firebase-sync-v2-20261104`
- `feat/firebase-sync` や以前のZIP・パッチ・bundleは取得も流用もしていない。
- main、GitHub Pagesの公開元・設定、既存端末の実データは変更していない。新Rulesは所有者が公開済み。実Firebaseの試験は新規の2試験UIDのデータだけを使用した。
- 再開後のGitHub APIでのブランチ作成：成功。初回の403は権限変更後に解消した。
- CLIのGit pushは引き続き認証情報不足。GitHub連携APIで全ソースを保存した。ローカルとリモートのtree SHA一致を確認。**GitHub保存済み・draft PR作成済み。**
- PR：https://github.com/bochibochi4646-ux/-hitotsuzutsu-pwa/pull/1
- 実装コミット：`a708723d9a59f9e6fff1c07cf2a6788ef1dec6e9`。元のローカルコミット `211fd57` は `checkpoint/local-211fd57` タグで保管。API経由で作成したためコミットSHAは変わったが、全ファイルのtree SHA `2c243c5ac00dc6d5f693f46c360094cd05569010` は一致した。
- 現時点のローカルコミットは `git rev-parse HEAD` で確認。復元用アーカイブの `RESTORE.txt` に作成時のSHAを記録する。

## 本人操作が必要なもの

1. Googleログインは本人が完了。Firebase Consoleから実設定・認証・承認済みドメイン・Spark・DB・現行Rulesを確認済み。新Rulesを未公開の下書きに入力し、Playground4ケースを確認済み。所有者がRulesを公開済み（Console表示「今日 • 7:28 午前」）。その後、実FirebaseへのクライアントSDK試験12件が成功。CloudflareログインAPIが403で失敗したため、このブラウザでのCloudflare認証は停止。代替のVercel連携を調べて追加を案内済み。Vercel連携と対象チーム承認は完了し、試用専用のVercelプロジェクトへ配置済み。Firebaseの新規プロジェクト・Webアプリ・DBは作成していない。
2. GitHubの権限は再開後に書き込み成功を確認済み。GitHubに関する追加の本人操作は現時点では不要。CLI認証を作ったり、秘密トークンを入力する必要もない。
3. Firebase Consoleでプロジェクト番号、Spark、登録WebアプリのappId、Web用config、メール/パスワード認証、承認済みドメイン、DB ID/edition/region、現行Rulesを照合済み。詳細は `docs/firebase-console-audit-20261104.json`。
4. 現行Rulesを `docs/firestore-rules-before-20261104.rules` に退避済み。SHA256は `3ccab844c4cd1bc997d22987fd5c3aa501e1d3d9854afa93d70cfc673f8956d8`。新Rulesは旧パスではなく新しい世代・セル・履歴構造を許可するために必要。理由とテスト結果を監査JSONに記録済み。旧Rulesは退避資料としてだけ保持し、今回の同期コードへ流用していない。
5. 旧Rulesは `users/{uid}/entities/{id}` と `users/{uid}/meta/sync` だけを許可し、新実装のパスを拒否するため、今回は新Rulesへ切り替える。旧実装のパスは新Rulesでは許可しない。ConsoleでDBルートが空、Authユーザーが0件であることを試験前に確認。データは削除していない。旧ルールが必要になった場合は退避ファイルから戻せる。
6. `firebase-config.js` にはConsoleで取得した実値を入力済み。所有者によるRules公開を確認後、接続フラグをtrueにしてビルド済み。実Firebase SDK試験12件成功。独立HTTPS試用先への配置を進める。仮APIキーは入れていない。

ユーザー提示の前回情報：projectId `todo-c3935`、番号 `566508136001`、Web app `hitotsuzutsu-pwa`、appId `1:566508136001:web:2f31fab5b4241c7e63c8c0`、authDomain `todo-c3935.firebaseapp.com`、DB `(default)` / Standard / `asia-northeast1`。これらは**今回Consoleでも一致を確認した情報**。

## 実装したもの

- 元の `core.js`、カレンダー取り込み、紙吹雪はそのまま再利用。`app.js` の保存入口と認証・移行UIを追加。
- 元の保存コードは `legacy-storage.js` にそのまま保存。既存DB `weekly-todo-v1`、store `state`、key `main` はアカウント保存先に使わない。
- Firebase Auth SDKによるメール/パスワード登録、ログイン、ログアウト、セッション維持、再設定メール。独自のパスワード保存やバックアップへの混入はしない。
- アカウント用DB `hitotsuzutsu-account-sync-v2`。`vaults` のキーは `[UID,generation]`、`preferences` はUID単位。元端末データの移行元UIDは別の所有者記録で固定する。
- オフライン変更とoutboxは、1つのIndexedDB readwriteトランザクションで永続化。Web Locksがなくても、アカウントの変更を原子的に保存。
- Firestore SDKはメモリーキャッシュ。共有のSDK永続outboxを作らず、UID+世代別の自前outboxからオンラインのtransactionだけで送信する。
- 認証が変わる前に世代トークンを無効化。購読・表示・フォーム・ファイル読み込み候補・コールバックを破棄。開始済みのリクエストは元UIDパスに固定され、別UIDパスへ付け替えない。
- 同一アカウントのonSnapshot購読、オンライン復帰・前面復帰・30秒ごとの再試行。再試行回数が尽きてもoutboxを消さない。
- バックアップは従来の `weekly-todo/version:1`。復元時は全端末への削除・置換の影響を確認する。
- Firebase SDK 13.2.0をesbuildでローカルバンドル。実行時にCDN、ChatGPTログイン、開発プラグインへ依存しない。SDKの管理された更新には再ビルドが必要。

## クラウド構造

| パス | 内容 |
| --- | --- |
| `users/{uid}/sync/meta` | schema、現行generation、サーバー順序rev、lastOp |
| `users/{uid}/generations/{g}` | staging/ready、初期フィールド数 |
| `users/{uid}/generations/{g}/cells/{key}` | 各編集項目の値、removed、rev、opId |
| `users/{uid}/generations/{g}/operations/{opId}` | 不変の変更履歴。before/after、元rev/操作ID、要求値、serverTimestamp |

keyの先頭：s=科目、t=繰り返しの基本情報、v=開始日ごとの版、e=追加タスク、g=配置区間、r=日別完了、o=日付移動、p=設定。科目の並び順も各科目のorderとして同期する。週間進捗は同期した元データから既存の計算関数で算出し、派生した百分率を別途上書きしない。

Rulesは本人UIDだけに上記の限定パスを許可。未認証・他UID・未知のパス・未知のフィールド・型や値域違反を拒否。通常編集はメタデータのrev、セル、新旧値の履歴を1つのtransactionで書く。物理削除と履歴の改変は拒否する。Rulesは項目単位の型・値域を検証し、アプリの `validateBackup` が項目間の整合性を検証する。段階的なデータ構造なので、すべての参照関係をRulesだけで横断検証しているわけではない。

## 競合で何が残るか

- 異なるタスク・異なる項目は別セルなので同時編集を保持する。フォームを開いたときから本人が変えた項目だけを書き込む。
- 同じ項目は、Firestore transactionが確定したサーバー順のrevで後の変更を採用する。端末時計で比較しない。
- 同時変更でRulesがpermission-deniedを返す場合は、メタデータをサーバーから読み直し、実際にrevが進んだ場合だけ再試行する。それ以外の権限エラーは隠さない。
- 名前などの同一項目、実施曜日の配列、同じ配置区間の終了日、並び順の同一値は、同じ項目として競合する。複数人の入力内容を文字単位・配列要素単位には合成しない。
- taskのdeletedFrom、科目のgone、繰り返し版のdeletedは削除優先。削除日は早い方を維持し、後から届いた未削除値で復活させない。意図した復元は新しい世代へ切り替える。
- 配置区間が重なった場合は、日付順に並べて次区間の前日で前区間を切る。完了日と両立しない区間も表示用に正規化する。採用されなかった生データは履歴に残す。
- operationsにはbefore/afterに加え、base内に元rev/操作IDと**要求された値**を残す。削除優先で採用されなかった要求も確認できる。ローカルのack済み操作もUID別に保持する。
- 一度のtransactionは最大100セル。大量ICS取り込み等はタスク単位を崩さず分割。端末へのキュー保存は全体で原子的だが、クラウドでは複数transactionなので途中状態が見える場合がある。100項目を超える単独タスクの履歴編集は管理ファイル復元を案内し、元データを残して中止する。

## 移行・復元の保護

ログインだけでは移行しない。「クラウドを使う」「端末データで始める」「統合」を選択。取り込み・統合は、元形式のJSON書き出し、保存済みチェック、本人データ確認が必要。科目は名前で対応づけ、統合するタスクIDは新規にするので既存と同じタスクでも重複し得ることを説明する。設定はクラウドを優先する。

まず新世代にデータをstagingし、サーバーから読み直して件数と元状態を比較。readyになった後、元generationとrevが変わっていないことをtransactionで確認して現行ポインタを切り替える。初回移行を複数端末で同時に行っても採用される世代は1つ。後から失敗した方は上書きせず再選択を要求する。

失敗したstagingと各移行チェックポイントは残す。元DB、前の世代、前世代のoutboxは削除しない。復元後の旧outboxは新世代へ再送しない。別端末が復元中に書き込んでrevが進んだ場合、復元の切り替えを中止する。復元確定後に届いた旧世代の書き込みは拒否する。

## 復旧方法

設定の「復旧用ファイルを書き出す」は、そのUIDの現行・端末上の旧世代・outbox・移行チェックポイントと、オンラインなら現行世代の最新2000操作を出力する。別UIDのキャッシュは含めない。古いクラウド世代の全履歴は自動ダウンロードしない。

```bash
node scripts/recover.mjs recovery.json --uid 対象UID --generation 対象世代 --output recovered.json
# 特定の操作だけを戻す場合（書き出しに含まれる現行世代の操作）
node scripts/recover.mjs recovery.json --uid 対象UID --generation 対象世代 --undo 操作ID --output recovered.json
```

このスクリプトはオフラインで元形式の管理ファイルを作るだけで、Firestoreへ送信しない。内容を確認してから、アプリの管理ファイル読み込み→全端末への影響確認→新世代への復元を使う。完全な時点復元ではなく、現在のキャッシュに指定操作のbefore/afterを当て直す方法。より古いクラウド履歴が必要な場合は、本人UIDでのページング取得を別途行う。

## テスト結果と未確認範囲

| 区分 | 状態 |
| --- | --- |
| 既存のロジックテスト | 25件成功 |
| 追加ロジック・fake IndexedDB | 既存分を含め41件成功。オフライン永続化、UID/世代分離、原子的更新、削除優先、項目競合、フォームの変更差分、大量取り込みを検証 |
| Firestoreエミュレーター | Auth分を含め15件成功。認可・形式拒否、SDK transaction、競合、履歴、冪等性、復元後の旧世代拒否、購読からのoutbox送信を検証 |
| Authエミュレーター | 登録、別UID、ログアウト、再ログイン、再設定メールのSDK呼び出しを検証。実メール受信は未確認 |
| Rules Playground | 新Rules下書きで4ケース成功：本人許可・未認証拒否・他UID拒否・規定外パス拒否。シミュレーションのみ |
| 実Firebaseへの認証済みSDK通信 | 実際のクライアントSDKで12件成功。2試験アカウントの登録・同一UID再ログイン・本人許可・他UID/未認証拒否・不正形式/規定外パス拒否・項目別同時編集・同一項目の収束/履歴・Bの設定分離・削除優先・同一アカウントの別SDK購読・ログアウト/再ログインを確認。NodeでのSDK試験で、実機試験ではない |
| 開発用Chromeでの画面操作 | タスク追加・完了・進捗・再読込・設定画面を確認。HTTPの内部QA先で、Service Workerは未確認 |
| iPad Safari / Android Chrome | 実機未実施 |
| ホーム画面PWA | 実機未実施 |
| 異なるホスト名のHTTPS試用環境 | https://hitotsuzutsu-trial.vercel.app/ へ配置成功。所有者チーム配下・READY。ブラウザ起動とオフライン準備表示を確認。認証後の画面操作・実オフライン再起動は未確認 |
| GitHub保存 / PR | 連携APIで保存成功 / draft PR #1作成済み。CLI pushは認証情報不足 |

エミュレーターテストのプロジェクトは `demo-hitotsuzutsu` のみ。本番projectIdでテストを走らせない。

```bash
npm ci
npm test
npm run build
# Java 21以上が必要
npm run test:rules
```

実行環境にJava17しかなかったため、公式AdoptiumのJava21 JREを一時領域へ取得して使用。依存はpackage-lock.jsonで固定。Firebase CLI 15.34.2、rules-unit-testing 6.0.0。エミュレーターの結果を実Firebaseや実機の成功とは扱わない。

## HTTPS試用環境と実機試験の再開

ChatGPTホスティングには配置していない。GitHub Pagesの設定変更もしていない。Cloudflareのログイン画面で `API Request Failed: post https://dash.cloudflare.com/api/v4/login (403)` を観測。原因を断定せず、追加の認証試行は停止。代替としてVercelの連携機能を案内したが、追加・接続の完了は未確認。接続後に対応するデプロイ方法と実際のアカウントプランを確認し、個人用Hobby無料枠で静的ビルドを別ホスト名へ配置する。`dist/` または試用用ZIPを、本人のCloudflare Pages等の独立したHTTPSホストへ配置する。Cloudflare Pages Direct UploadはZIP/フォルダに対応している。別パスの同一 `bochibochi4646-ux.github.io` を保存領域分離とみなさない。実際に返された試用ホスト名を記録し、必要ならFirebase承認済みドメインへ追加する。推測のURLは配布しない。

試用URLと本番は別originであることを確認。公開中の端末から移行する場合は、本人が本番の設定から管理ファイルを書き出して試用環境へ読み込み、元のDBへは接触しない。

1. iPad Safariで試用HTTPSを開く。試験アカウントAを新規登録し、空のクラウドで開始。Android ChromeもAでログインしてクラウドを選ぶ。
2. Aで毎日・固定・追加を作成。両端末で名前・科目・曜日・移動・順序・完了・テーマが反映するか確認。スクリーンショットは本人が必要なものだけ共有する。
3. Androidをオフラインにし、別タスクと同じタスクの別項目を変更。アプリを終了して再起動し、変更と送信待ちが残るか確認。iPadで変更後、Androidを復帰して両端末の収束と履歴を確認。
4. Androidオフライン中にiPadで削除。Androidの古い編集を送っても復活しないことを確認。同一項目の競合と復旧ファイルも確認。
5. オフライン変更を残したままAからログアウトし、Bでログイン。BにAのタスク・設定・履歴・送信待ちが出ないことを確認。Bで作成後Aへ戻し、両方の分離とAの再送を確認。
6. 旧形式バックアップの書き出しと保存確認、端末取り込み、クラウドを使う、統合、同時初回移行、失敗時の再選択、復元の影響確認を試験データで確認する。
7. Safari/Chromeの共有メニューからホーム画面へ追加。初回オンラインでオフライン準備を確認後、ホーム画面PWAで起動・編集・終了・再起動・復帰を確認する。
8. 実FirebaseのSDKでA自身の許可、AからBへの拒否、未認証の拒否、不正形式の拒否を実施。Playgroundの成功だけで代用しない。

本人から結果を受け取るまで実機成功欄を埋めない。開発ブランチはGitHub保存済みで、main向けのdraft PR #1がある。以降の変更もこのブランチだけへ保存し、PRを更新する。mainへマージ・本番公開・自動マージは、所有者の明示許可まで行わない。

## 費用・制限

Firebase公式情報を2026-11-04に確認：Standard無料枠は保存1GiB、read 50,000/日、write 20,000/日、delete 20,000/日、送信10GiB/月。プロジェクト全体・1DBで共有。Authenticationには別の回数制限もある。無制限ではない。

通常1項目編集はセル・メタ・履歴で基本3write。k項目ならk+2write。transaction再試行、Rulesの依存ドキュメント読み取り、各端末の購読、再接続には追加readが発生する。初回は全現行セルを読む。stagingは項目ごとのwriteに検証用readが加わる。

履歴・削除記録・旧世代・ローカルack記録・移行チェックポイントは自動削除しないので増加する。大量運用ではエクスポート確認後の整理計画が必要。現状は勝手な自動削除・TTL・有料バックアップを追加していない。無料枠超過時はoutboxを保持して同期エラーにし、再試行する。ブラウザの容量不足やOSによるサイトデータ削除には別途JSONバックアップが必要。

閉じたアプリの常時バックグラウンド同期、OSが停止したプロセスからの送信、初回からオフラインでの認証・移行は保証しない。ホーム画面版とブラウザ版の保存/認証共有の挙動も実機で確認が必要。ホーム画面版で再ログインが必要なら同じアカウントを使う。

公式参照：

- https://firebase.google.com/support/release-notes/js
- https://firebase.google.com/docs/auth/web/password-auth
- https://firebase.google.com/docs/firestore/manage-data/transactions
- https://firebase.google.com/docs/firestore/quotas
- https://firebase.google.com/docs/rules/unit-tests
- https://developers.cloudflare.com/pages/get-started/direct-upload/

## 実Firebase試験の再実行について

`node scripts/live-firebase-check.mjs --allow-live-test-data` は、指定済みの既存プロジェクトで新しい試験アカウント2件とそのUID配下のフィールド・履歴を作る。通常の `npm test` やビルドでは実行しない。admin認証情報は使わない。パスワードはプロセス内で生成し、そのプロセスのメモリーだけで使用する。JSON・ログ・Firestoreへ保存しない。再実行のたびに試験データは増えるので、必要な場合だけ実行する。

公開可能な結果は `docs/live-sdk-results-20261104.json`。試験UID等の詳細はGit対象外の `local-evidence/live-sdk-result.json` にある。試験アカウント・データは自動削除していない。オーナーがFirebase Consoleで `hitotsuzutsu-test-` のメール接頭辞を識別して必要時に整理できる。一般利用者のアカウントや端末データには書き込んでいない。

## 試用ホストの認証エラーで再開するとき

CloudflareのログインAPI 403はPWA/Firebase通信の失敗ではない。実Firebase試験12件の成功とGitHub保存は維持されている。Vercelは発見済みだが追加・連携は未確認なので、利用可能なツールと接続状態を確認してから使う。実行アプリに開発用連携への依存を追加しない。Vercelが使える場合は既存の開発ブランチの `dist/` だけを配布し、本番GitHub Pagesやmainは変更しない。無料Hobbyプランは個人・非商用向け。公式確認先：https://vercel.com/docs/plans/hobby

## Vercel Dropの仮配置まで完了

準備済みの静的ビルドZIPをVercelの新規作成画面から読み込んだところ、期限付きの一時配置が作成された。

- 仮URL：https://prompt-kazoo-sdjsyuk.tmp.now/
- ブラウザでアプリのHTTPS起動を確認。設定に「オフライン利用の準備ができたよ」と表示された。実際の機内モード再起動や端末試験はまだ。
- Vercelは「Claim your project before it expires」と表示。**所有者への保存は未完了で、永続URLとして案内しない。**
- Claim Projectから既存アカウント用のLog Inへ進め、本人へ画面を引き継ぐ。所有権取得コードを含むURLは、この資料・GitHub・チャットのリンクへ記録しない。
- 所有者のログイン・Claim後に管理画面、Hobbyプラン、最終URLを確認する。期限切れになった場合はこの仮URLを成功扱いせず、所有者ログイン後に既存アップロード/プロジェクトの状態を確認してから再配置の要否を決める。
- この時点ではVercelの連携ツールがなかったが、ブラウザからの静的配置は利用できた。main・GitHub Pagesは変更していない。

## Vercel連携後の再開状況（2026-11-04）

Vercelの連携ツールが利用可能になり、認証済みユーザーの取得に成功した。アカウントのbilling.planはhobby、statusはactive、dataCache.excessBillingEnabledはfalseだった。課金設定は変更していない。

スコープ未指定のチーム・プロジェクト一覧は空だった。認証済みユーザーに記載されたdefaultTeamIdを明示すると、対象スコープ `nnn-5bf2` へのチーム取得・プロジェクト一覧が403 forbiddenになった。したがって一覧が空という結果から「プロジェクトが存在しない」とは判定しない。仮配置のClaim完了・永続URLは引き続き未確認。

APIが返した復旧方法は `authorize_team_access` による既存接続の対象チーム承認。本人へ10分有効・単回使用の承認リンクを案内し、承認後に同じteamIdでプロジェクト一覧を再取得する。再接続やトークンのチャット貼り付けは不要。リンク自体はこの資料やGitHubへ保存しない。

次の手順：対象チームのアクセス承認 → チームプランと既存プロジェクト/仮配置の所有状態を確認 → 既存配置を再利用できるか判断 → 永続した別ホスト名のHTTPSで認証・同期・PWA検証 → 実機試験を本人へ引き継ぐ。mainと既存GitHub Pagesには変更しない。

## 所有者チームへのHTTPS試用配置（2026-11-04）

本人が対象チームへのアクセスを承認し、同じ接続でチーム取得・プロジェクト一覧が成功した。既存プロジェクトは0件だったため、試用専用のVercelプロジェクト `hitotsuzutsu-trial` を作成。期限付きDropのClaimを完了したという意味ではなく、所有者チームに新しく静的ビルドを保存した。古いtmp.nowのURLは以後使用しない。

- 試用URL：https://hitotsuzutsu-trial.vercel.app/
- Vercelチーム：nnn-5bf2 / team_cZnDie5G1W77xjQcLHA2SzMj
- 試用プロジェクト：prj_fZssfCY3TNAlCN8q0MlLFWswy0Y4
- 配置ID：dpl_CRY2FKbKYGVsm66YvR8o6vEjKRrC、状態READY、ドメインverified=true。
- 配置元：開発ブランチの5f9364401236a73b80300985cacca7636db91f25。ビルド後にソース差分なし。distの静的ファイル23件のみアップロード。リポジトリ・履歴・試験利用者情報はアップロードしていない。
- API上のtargetはproductionだが、これは**独立した試用専用Vercelプロジェクト**内の固定URL用スロット。本番GitHub Pagesへのリリース・main変更ではない。
- GitHubリポジトリの自動デプロイ接続は作っていない。Functions/Storage/Analytics/DB等もVercelへ追加していない。アプリは独立した静的PWAと既存Firebaseで動く。
- 所有者の認証済みアカウントはhobby/activeを確認済み。支払い・プラン・超過課金設定は変更していない。
- 試用URLをChromeで開き、アプリ起動、未ログイン表示、設定の認証ボタン、「オフライン利用の準備ができたよ」を確認。実際に通信を切った再起動・ログイン後のUI・Safari/Android/ホーム画面PWAの試験は未実施。
- Firebase承認済みドメインは今回追加していない。現在はメール/パスワード方式と既定の再設定メールを利用。新ホストでの実ブラウザ認証結果を確認し、ドメイン拒否など具体的な必要性があれば既存一覧を確認して追加する。OAuth方式は追加していない。

次は試用画面の「設定 → ログイン・新規登録」で本人に試験用アカウントを作成してもらう。既存の普段使いデータは取り込まず、初回は「空のクラウドで始める」。パスワードは本人だけが画面へ入力し、チャット・JSON・ログへ記録しない。その後チャッピーが認証後の画面操作と同一アカウントの別タブ購読を検証する。別タブは実機2端末の代用にはしない。実機手順は上記のチェックリストで本人の結果を待つ。

## 認証後の実ブラウザ試験（2026-11-04）

本人が試用画面でアカウントAを登録し、空のクラウドで開始した後の「同期済み」を確認。試用URLのChrome上で実Firebaseへ通信して、毎日・固定・追加タスク作成、完了と進捗、日付移動、削除、ダークモード、オンライン再読込後の認証とデータ維持を検証した。別タブへ変更が反映することを確認。ただし2タブは同一ブラウザプロファイル・同一IndexedDBを共有するため、独立した2端末の試験とはみなさない。

同じタスクの編集フォームを両タブで開き、一方で名前を変更して保存した後、古い値を表示したままのもう一方で科目だけ変更して保存。新しい名前と科目が両方残った。週間進捗は1/6・17%、当日は1/2・50%で両タブが一致。

元形式weekly-todo/version:1の管理ファイルを書き出し、実ファイルの生成とpasswordフィールドが含まれないことを確認。書き出し後に一時タスク追加と固定タスク削除を行い、その管理ファイルを読み込んだ。全端末・削除・送信待ち退避の影響を確認する画面を経て復元し、別タブでも固定タスクが戻り一時タスクが表示されなくなった。復旧用ファイルをダウンロードし、現行と旧世代の両方が同じUIDだけを含むことを確認。recover.mjsで旧世代の一時タスクをオフライン再構成できた。生の管理・復旧ファイル、アカウントのメール・UIDは公開Gitへ追加しない。

別タブで未保存の編集フォームを開いたまま、他方でログアウト。SDKの認証変更が届いた後に両タブの前ユーザー表示・フォームが消えることを確認した。未保存のフォーム入力は送信されていない。一方で状態表示だけが「初回移行待ち」となっていたので、signed-outを「未ログイン」と表示するよう修正。既存ロジック41件とビルドを再実行して成功。試用先への反映後の表示確認を続ける。

詳細：docs/browser-ui-results-20261104.json。次は2つ目の試験アカウントBの登録を本人へ引き継ぎ、Aのデータ・設定が出ないか画面とバックアップで確認する。未送信変更を残した切り替え、実機・実オフライン再起動はまだ未確認。

### 状態表示修正の試用反映

修正コミットfa08c440d80e99efb44b7f01c8e4022fb2e88aa7を試用専用Vercelへ再配置。配置ID dpl_6aUGCvi95PzGWQmprdN6TnhjpnKa、READY、固定URLは同じ。Node上でSyncEngineのログアウト後activate(null)が「未ログイン」を返すことも確認した。試用画面を再読込すると未ログインの端末保存モードで起動し、Aのタスク・ダーク設定は表示されない。修正後に認証して再びログアウトするUI経路は、B登録後に検証する。

本人への次の依頼は、渡した試用画面でAと異なるメールの試験アカウントBを新規登録し、「空のクラウドで始める」を選ぶこと。Aの保存領域・管理ファイルは取り込みに使わない。Bの登録後に画面・設定・バックアップ・復旧情報の分離を調べ、Aへの再ログインも本人の安全な入力で行う。
