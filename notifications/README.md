# 通知機能の設定・再開手順（2026-11-06）

現状：コード実装・自動試験済み。送信Worker/D1の本人アカウントへの配置、PWAとの接続、実通知・実機試験は未実施。`reminder-config.js` は意図的にnull。設定画面で未接続と表示し、通知のオン/テストを無効にする。未設定のまま完成扱いにしない。

## 動作

- 初期時刻20:00、端末・UIDごとに変更/オフ。初回オンではブラウザの許可が必要。ログアウト/別UIDへの切替で元UIDの通知を停止し、戻った場合は再度オンにする。
- 毎日1回、残りが0なら通知しない。12文の中からUIDと日付で日替わり。タイトルは「ひとつずつ。」。文面はreminders.js。
- 毎日/固定/1日、完了、移動、繰り越しは既存core.jsの計算をそのまま使用。
- 同じアカウントのオンライン端末は、通知オフの端末でも送信先がある場合に残り件数を更新する。FireStoreのgeneration/revと一致する、送信待ちなしの状態だけ使用。
- 通知サーバーにはタスク名・パスワード・管理ファイル・サービスアカウントJSONを保存しない。UID、通知先/暗号鍵、端末の時刻/タイムゾーン、日付別残り件数、同期メタだけを保存。
- Firebase IDトークンはAPIへの認証と本人のFirestoreメタ読取時にメモリー内で使用。ログやD1に保存しない。JWT署名/issuer/audience/expiryを検証。UIDはJWT由来で、クライアント指定UIDを信用しない。
- Firestore Rulesやスキーマは変更しない。管理者キーも不要。本人のSDKトークンでメタだけを読む。数値スナップショットの値は所有者本人から受け付け、他UIDへの書込/送信は拒否。

## 無料運用の構成

既存PWAはVercel試用/将来のGitHub Pagesを維持。送信だけ所有者のCloudflare Workers Free + D1。毎分Cronで期限の端末を最大4件処理（D1の呼び出し数/CPU制限を抑える）。Blaze、Firebase Functions/Hosting/Storage、有料Vercelは不要。自動的な課金/プラン変更はしない。Cloudflare実アカウントの無料枠・CPU使用量は配置時に確認する。無料枠は無制限ではない。

2026-11-06に公式確認：Vercel Hobby Cronは1日1回・指定時刻の1時間以内の精度で、自由な時分に複数端末を通知する用途には不適。CloudflareのCronは毎分設定可。D1 Freeはread 500万行/日、write 10万行/日、計5GB。Workers Freeは10万request/日、Cron CPU等の制約あり。超過時は通知処理が失敗/停止し得るがタスクやoutboxは削除しない。拡大運用は計測して見直す。

公式資料：
- https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- https://vercel.com/docs/cron-jobs/usage-and-pricing
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://firebase.google.com/docs/auth/admin/verify-id-tokens
- https://github.com/block65/webcrypto-web-push/blob/master/packages/web-push/README.md

## 所有者の接続後に行うこと

1. 所有者がCloudflareへログイン。Workers Freeを使い、支払い情報や有料プランを要求されたら停止。既存Cloudflareリソースを削除/上書きしない。以前のCloudflareログインAPI失敗が再現したら原因を断定せず停止・別途相談する。
2. 試用専用D1 `hitotsuzutsu-reminders-trial` とWorker `hitotsuzutsu-reminders-trial` を作成（同名があれば内容を確認し、勝手に上書きしない）。D1へschema.sqlを適用。
3. `notifications/wrangler.jsonc` に実際のDB IDで `d1_databases: [{binding:"DB",database_name:"hitotsuzutsu-reminders-trial",database_id: 実値}]` を追加。ダッシュボードならWorkerのBindingsからD1をDBという名で紐づける。DB IDは認証秘密ではない。
4. `node scripts/create-notification-keys.mjs` でVAPIDを生成。既存秘密ファイルは上書きしない。`.secrets/notifications-vapid.json` の値をWorkerのSecrets `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` に登録。秘密値をチャット、GitHub、スクリーンショット、PWAのJSに出さない。キー入力/重要な権限が必要なら本人に引き継ぐ。
5. `npm ci && npm run build:notifications`。出力notifications/dist/worker.jsをWorkerへ配置。Cronは `* * * * *`。環境変数FIREBASE_PROJECT_ID/ALLOWED_ORIGINS/VAPID_SUBJECTはwrangler.jsonc参照。公開/試用PWAの必要なoriginだけを許可し、ワイルドカード禁止。Firebase承認済みドメインへWorkerは追加不要（Firebaseログイン画面のホストではない）。
6. 実Workerの/configを許可origin付きで確認。実URLをreminder-config.jsへ設定してPWAを再ビルド。実通知確認前は固定試用URLへの切替を急がず、通知確認専用プレビューoriginをALLOWED_ORIGINSへ加える（保護設定を無断で弱めない）。main/Pages本番は未許可のまま。
7. 2試験UIDで本人認可・他UIDの上書き/テスト通知拒否を実Workerへ確認。実Firestoreメタのrevision一致/不一致を確認。実データを使わない。
8. iPad/Androidのホーム画面PWAで本人が通知をオンにしてOSの許可を押す。テスト通知で受信を確認。数分後に設定してアプリを閉じ、予定通知/0件無通知/時刻変更/オフ/ログアウト抑止を確認。OSの許可はエージェントが勝手に押さない。写真やコード/トークンをチャットへ貼らせない。
9. 結果と実URL/配置IDをHANDOFF/PRへ追記。通知が実機で届くまでは「実装/自動試験済み、接続/実通知確認待ち」と報告。

## 制限・安全性

- iPad/iPhoneはホーム画面アプリ（iOS/iPadOS16.4以降）の通知許可が必要。通常のSafariタブだけではオンにできない環境がある。
- ブラウザ/OS/回線・集中モードで遅れる/届かないことがある。定刻ぴったりは保証しない。15分超の遅延Cronは翌朝などの遅い催促を送らない。送信先失効404/410は購読を解除。
- 昨日〜34日先の36日分を計算する。すべての端末を35日以上開かなければ件数が不足するので通知しない。期限切れに誤った件数を出さない。どれかの端末をオンラインで開くと更新。オフライン端末だけの未送信変更はサーバーが知らないので反映不可。
- HTTP失敗は2分後に再試行、15分を超えるとその日の通知は見送り。同時CronのDBリースとSWのUID/日別重複抑止で、通常は同日に重複表示しない。配信/表示は厳密なexactly-once保証ではない。エッジ実行のCPU上限は実Workerで測定する必要がある。
- ログアウト前にローカル通知ガードを無効化し、既表示の通知を閉じる。停止用の端末別256bit capabilityをキューへ残し、通信復帰後に送信側も解除。前UID/ログアウト中のpushはSWが表示しない。SafariのuserVisibleOnly要件とオフライン切替時の抑止の実機挙動は未検証。抑止されたpushが続くとブラウザが購読を解除する可能性は残るので、実機確認で再オンも確認する。
- 通知設定や購読秘密は既存JSON管理ファイル/復旧ファイルに含めない。時刻などの通知設定は端末/UID別の専用キーで保存。他端末へ自動同期する設定ではない。

## 検証の区分

開発/テストにはNode.js 24を使用（node:sqlite）。完成PWAの実行にNode.jsは不要。

自動テスト61件成功（元47 + 通知14）。Node SQLiteで実SQLを実行し、署名付きJWT、Web Push暗号化、スケジューラ、UID/日付/件数分離、オフライン停止capability、SWのログアウト抑止、クライアント設定分離を検証。mock fetchの成功を実通知の受信とは扱わない。

ビルド・JS構文・Workerのブラウザ向けバンドル成功。Cloudflareエミュレーター/実Worker/通知に関する実Firebase SDK/実機/PWA通知の受信は未実施。既存Firebase Rulesテスト・SDK・本人実機の成功記録とは区別する。
