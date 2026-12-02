# 端末内保存への切り替え（2026-12-02）

自動同期を終了するという所有者の依頼に対応。main / GitHub Pages 本番は変更しない。試用先 hitotsuzutsu-trial.vercel.app のみ更新する。

## 実装

- アプリは Firebase SDK を読み込まず、Auth 初期化・ログイン・Firestore 購読・送信・再試行を起動しない。
- dist は明示的なファイルリストで構成。Firebase SDK/config、sync/engine.js、sync/ui.js は配布対象外。旧同期コードと Rules は過去データの仕様・テスト用にリポジトリに保持。Firebase 依存は devDependencies。
- 既存 UI、ホーム/週間の分離、今日へのスクロール、ICS 固定初期値、1日タスク、テーマ、進捗、履歴、PWA は維持。
- 新規 DB `hitotsuzutsu-local-only-v1` の state/main に保存。IndexedDB の単一 readwrite transaction で読み取り・変更・検証・保存し、Web Locks がない場合も複数タブの独立変更を保持。
- 元 DB `weekly-todo-v1/state/main` と `hitotsuzutsu-account-sync-v2` は読み取りのみ。Firebase Auth の内部保存領域は読まない。クラウド・ユーザー・Rules・以前の outbox は変更しない。
- 初回は自動でデータを選ばない。旧端末データ、UID/世代別キャッシュ、JSON、空の開始から本人が選択。複数アカウントを統合しない。outbox のローカル変更は overlay/materialize で反映してコピーする。
- データありの開始は、選択した管理 JSON の書き出しと保存確認チェック後のみ。選択元が書き出し後に更新された場合は再バックアップを要求。保存領域へはコピーだけ行い、二重初期化は atomic transaction で拒否。
- JSON 復元では、既存の端末内保存状態を checkpoints へ退避してから同じトランザクションで置換。不正データ/容量エラー/中断では両方をロールバック。復旧ファイルは設定から書き出せる。
- ローカル DB の最初のコピーも checkpoints に残す。通常の編集ごとの無制限履歴は作らず、復元時のみ増える。旧 UID/世代キャッシュは引き続き元 DB に残る。

## 所有者の操作（各端末・利用ブラウザ/PWAで）

1. 可能なら更新前に、今のアプリの設定 → 管理ファイルを書き出す。iPad/Android それぞれの JSON を端末へ保存する。チャットに渡さなくてよい。
2. 古い版の全タブ・ホーム画面 PWA を閉じる。同じ試用 URL をオンラインで開き、必要なら一度再読み込み、閉じて開き直す。ブラウザのサイトデータや PWA を削除しない。
3. 「端末内保存に切り替えよう」で使うデータを選ぶ。確実に最新の旧版 JSON があるなら「管理ファイル（JSON）から取り込む」を推奨。「管理ファイルを選ぶ」ボタンからファイルを開く。
4. キャッシュを使う場合は UID/世代と件数を確認。「最後に使用」はその端末の preference と一致する世代を示し、クラウドの最新という保証ではない。
5. 「選んだデータをバックアップ」で JSON を保存し、保存確認にチェックして「このデータで始める」。ダウンロード開始だけでは保存成功を判定できないため本人が保存先で確認する。
6. タスク・科目・完了・設定が残っていることを確認。設定に「この端末に保存」、上部に「この端末に保存済み」が出れば新版。
7. 各端末でタスクを変更し、再起動後も残ること、別端末へ反映されないことを確認。これ以後は各端末が独立。別端末へ同じデータを移す場合は JSON を手動で移す。

## 制限と注意

- ローカルのログイン制限はない。同じブラウザを共有する人は保存されたローカルデータを操作できる。端末のロックで管理する。
- 新版はクラウドを読まない。キャッシュが古い/ない端末では、その端末にないクラウド専用データは取得できない。必要なら旧安定版の固有 URL https://hitotsuzutsu-trial-7ky6rgkiz-nnn-5bf2.vercel.app/ に本人がログインして管理 JSON を書き出す。固有 URL は別 origin で、旧試用 URL の未送信変更は読めない。作業後は必ず閉じる。
- 開いたままの旧版・旧キャッシュ・以前の固有 URL は引き続き同期しうる。全端末で旧版を閉じて更新する。バックエンド Rules を拒否へ変更する作業は今回行っていない。
- 新版への更新は Service Worker の反映に再読み込みが必要な場合がある。データ削除による更新は案内しない。
- 保存完了表示の前に強制終了すると、未完了の保存は保証できない。OS/ブラウザによるデータ削除にも備え JSON を定期保存。
- Firebase プロジェクト/アカウント/DB を削除する必要はない。削除は今回の依頼に含めず、復旧用に残す。追加の課金設定、サービスの有効化、権限拡大なし。
- 管理 JSON と復旧ファイルは個人データを含むため公開 repo/配布ファイルには入れない。

## 検証区分

- ロジック/fake IndexedDB 自動テスト：57件成功（今回追加10件）。旧同期テストは過去仕様の回帰試験であり、新版のクラウド通信を意味しない。
- 構文、ビルド、git diff --check：成功。dist から Firebase SDK/config/transport を除外し、SW の全参照が存在することを確認。
- 確認用 HTTPS Preview：dpl_BNhfMYiwYnUbaf8WoUqhetmggKKi / https://hitotsuzutsu-trial-f0bqtodwq-nnn-5bf2.vercel.app/ 。空からの開始に確認必須、タスク追加/完了/保存完了後のリロードで保持、ダーク/テーマ、JSON 書き出し/復元、復元でテーマと完了記録の復帰、設定にログイン/同期操作がないこと、オフライン準備完了表示を確認。
- ブラウザ console には拡張機能 `chrome-extension://…/content-script.bundle.js` のメタデータ送信エラーが記録された。アプリのエラーと混同しない。拡張ログが多く網羅的な console 無エラーの主張はしない。
- 高速な操作直後に待たず reload する試験では書き込み開始前の完了操作が残らず、保存完了表示を確認してからのリロードでは保持。強制終了前の未完了保存を保証しない。
- Firebase Emulator / Rules Playground / 実Firebase SDK：今回未実施。新版は SDK 自体を配布せず Rules も変更しない。
- iPad Safari / Android Chrome / ホーム画面 PWA 実機で今回の切り替え：本人操作待ち。過去の同期成功を今回の試験として扱わない。

## GitHub のアクセス方針

所有者の指示に従い、GitHub 読み書きの繰り返し・並列・短時間の大量要求を避ける。変更はまとめて保存。エラーが出た GitHub 操作は再試行しない。2026-12-02 時点の公式規約と API ベストプラクティスを確認。

- https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies
- https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
- https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

ブランチ：work/local-only-20261202。開始時 main は dbc3a90937c005a363305cdca0fea0e22b611319。旧同期ブランチの 9109514 から作成し、退避済み通知取り消しコミット 48a878f を保持した上で今回変更。main へは戻さず、既存 UI 改良を維持。

## 最終反映・再確認待ち

- 試用固定 URL： https://hitotsuzutsu-trial.vercel.app/
- 最終配置： dpl_AQkVLrnb6jT2WvnMYe4g7nVCyuKL / READY。API で固定 URL の alias への割り当ても確認。
- 最終コードの検証用固有 URL： https://hitotsuzutsu-trial-gtz034mvu-nnn-5bf2.vercel.app/
- 初回ファイル取り込みは、select の change から自動で chooser を開かず、明示的な「管理ファイルを選ぶ」ボタンで開くように修正。ボタン単独からも取り込み元を JSON に切り替える。壊れた旧 DB があってもほかの UID キャッシュと JSON 取り込みを使える。
- 最終コードは自動テスト57件、構文/ビルド/diff check成功。初回取り込みのボタンを自動テストし、データの初期化が勝手に行われないことも確認。
- 最後のブラウザ filechooser.setFiles の呼び出しで接続が長時間停止し Transport closed。初回 JSON 取り込みの完了は未確認。再試行の連打はしない。
- 所有者の依頼で 2026-12-02 18:43 JST に1回だけブラウザ再確認を予約。試験用の JSON を検証用固有 URL でのみ使い、ユーザーの元データや Firebase を変更しない。失敗時は反復せず未確認を報告。GitHub 書き込みや追加配置はこの再確認の範囲外。
- GitHub / PR の実際の保存結果は最終報告を参照。この記録だけを push 成功の証拠として扱わない。
