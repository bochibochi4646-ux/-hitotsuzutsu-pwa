# 現在は端末内保存版（2026-12-02）

自動同期とログインを終了し、既存のタスク/ICS/進捗/設定/PWAを維持。`npm run build` で Firebase を含まない静的 `dist/` を作成する。初回はバックアップと確認付きで旧端末データをコピーする。詳細・手順は [docs/LOCAL_ONLY.md](docs/LOCAL_ONLY.md)。以下は開発履歴を含む旧説明。

# 開発状態について

このブランチはFirebase同期の開発版。現在の公開mainは変更していない。Firebase Consoleの実設定と現行Rulesは確認済み。`firebase-config.js` に実値を入力し、所有者によるRules公開後に接続を有効にした。実FirebaseへのSDK試験12件は成功。実機試験と独立HTTPS試用環境は未完了。GitHub保存とdraft PR #1は作成済み。詳細と再開手順は [HANDOFF.md](./HANDOFF.md) を参照。

開発・確認：`npm ci` → `npm test` → `npm run build`。Java 21以上で `npm run test:rules`。`dist/` が独立PWAの配布物。ルートにもオフライン用SDKバンドルを同梱しており、GitHub Pagesの静的構成を維持できる。`npm run build` はアプリの配布物とService Workerのキャッシュ識別子を更新する。

# ひとつずつ。独立版PWA v2.0 開発版

https://bochibochi4646-ux.github.io/-hitotsuzutsu-pwa/
👆🏻ここから入れる

ビルドやサーバー側プログラムなしで動く週間ToDo。HTML・CSS・JavaScript・画像だけの構成。未ログインではIndexedDBへ保存。Firebase接続設定を確認して有効化した後は、メールとパスワードによる認証と同一アカウントの端末間同期を利用できる。AI API・外部フォント・解析サービスは使わない。

## 公開前の準備：今のタスクを引き継ぐ

1. 旧アプリの「設定 → データ管理 → 管理ファイルを書き出す」でJSONを保存。
2. 独立版を新しいURLで公開した後、「管理ファイルを読み込む」でJSONを選ぶ。
3. 内容を確認して復元する。

URLやブラウザが変わると保存領域も変わる。元のデータが自動で新しいURLへコピーされることはない。JSON管理ファイルは公開用ZIPや公開リポジトリに入れない。

## Cloudflare Pagesで公開する

Cloudflareアカウントで管理する継続公開用の方法。単にZIPを「ファイル」アプリで開く方法ではPWAとしてインストールできない。

1. Cloudflareのダッシュボードで Workers & Pages を開く。
2. Create application → Get started → Drag and drop your files を選ぶ。表記は画面によって異なる場合がある。
3. 好きなプロジェクト名を入力し、独立版の公開用ZIPをアップロードする。
4. Deploy site（または Save and Deploy）を押す。
5. 発行された https://…pages.dev のURLを開く。

ZIPの直下にindex.htmlがある構成なので、そのままアップロードできる。

公式手順：https://developers.cloudflare.com/pages/get-started/direct-upload/

## GitHub Pagesで公開する

1. GitHubで公開（Public）リポジトリを作る。GitHub Freeでは公開リポジトリでPagesを利用できる。
2. ZIPを展開して、中身をリポジトリの直下へアップロードする。index.htmlが直下にある状態にする。
3. Settings → Pages → Source を Deploy from a branch にする。
4. main と /(root) を選び Save。
5. 発行された https://…github.io/…/ のURLを開く。

公式手順：https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site

公開されるのはアプリのファイル。利用者が入力したToDoはそれぞれの端末内に保存する。

## ホーム画面へ追加する

最初はオンラインでURLを開き、設定に「オフライン利用の準備ができたよ」と表示されることを確認する。

- iPad・iPhone：Safariで開く → 共有 → ホーム画面に追加 → Webアプリとして開くをオン → 追加。
- Android：Chromeで開く → メニュー → ホーム画面に追加／アプリをインストール。
- PC：Chrome・Edgeのアドレスバーやメニューのインストール項目。

ホーム画面に追加したアイコンから起動する。初回の取得後は、キャッシュが残っていればオフラインでも利用できる。iOS・Androidの実機で、機内モードでの起動・保存を最終確認してね。OSやブラウザによるデータ・キャッシュ削除に備え、定期的にJSONを書き出しておく。

## 操作

- タップで完了・未完了。長押しまたは「…」から編集・移動・削除・並び替え。
- 追加画面で毎日・固定・1日の種類を選択。
- 未完了の1日タスクは翌日に繰り越す。固定・毎日の完了は日ごとに独立。
- 週間計画は日曜日はじまり。1日／7日表示、横スワイプで移動。
- 設定から科目・カラー・テーマ・毎日／固定タスクを変更。
- 追加画面・設定の「ICSから追加」から、予定ごとに毎日・固定・1日タスクを選んで取り込める。1日タスクはICSの開始日に1件だけ登録し、日付を変更できる。繰り返しや追加日付の自動展開はせず、時刻は使わない。名前・科目・曜日も登録前に修正できる。
- 100％達成時に紙吹雪。端末で動きを減らす設定が有効なときは演出を省く。

## 更新とローカル検証

ファイルを編集した後はsw.jsのCACHE名も新しいものに変え、同じURLへ再配置する。保存済みのデータは端末内に維持する。

PCにPython 3がある場合は、展開したフォルダで以下を実行する。

```sh
python3 -m http.server 8080
```

ブラウザで http://localhost:8080 を開く。iPadからのインストールには公開先のHTTPS URLを使う。

Node.jsがある環境では、依存パッケージの追加なしで次を実行できる。

```sh
node --test tests/*.test.js
```
