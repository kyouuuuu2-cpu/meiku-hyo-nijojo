# メイク表（スマートプレイスイン 二条城）引き継ぎメモ

四条堀川版 https://github.com/SPI-shijohorikawa/meiku-hyo の v3.30 をコピーして作った。共通の仕様（タップの順番・メイクスタッフ用・自動割当・日付・iPad の PDF 印刷など）と経緯は、そちらの HANDOFF.md を見る。ここには違いだけを書く。
ユーザー：陳。チャットの返事は**簡体字中国語**で短く、ページの表示は日本語。

## 四条堀川版との違い
- 部屋：33室（3F 301〜312、2F 201〜212、1F 101〜109）。出典は店の「連泊表」の写真（2026-12-22）。`OR` に並びとマスの文字を書き、`ROOMS`・`TYPE_OF` はそこから作る（四条堀川版の `FLOORS` はない）。
- タイプ：`W`＝ツイン（シングル2台、27室）、`T`＝トリプル（シングル3台、6室：102・108・202・212・302・312）。A・B の違いは清掃に関係ないので分けない（ユーザー確認済み）。ダブル・4ベッドはない。
- 印刷（`origTable`）：17行・列幅は四条堀川版と同じ。3階分なので右の集計と下の凡例の位置を組み直した。
- 保存のキー：`makehyo-nijojo-*`。
- 画面に小さい字の説明を置かない（ユーザーの希望）。説明は右上の「！」→ `helpDlg` の絵（SVG、コード内で描く）に入れる。
- iPad・iPhone の印刷：`pdfWarm` が表の変更から1秒後に裏で PDF を作り（`pdfCache`、印刷用の html が同じときだけ使う）、押したらすぐ `navigator.share`。開けなかったときだけ `pdfDlg`。
- ふだんは連泊表だけ（`LITE`）。左上のSPIアイコンを5回続けて押すと、全部のタブが出る。もう一度5回か、ページの更新・開き直しで隠れる（sessionStorage `makehyo-nijojo-full` は次の1回の読み込みだけの印。ページが自分で読み込み直すときは `keepFull()` で出したまま）。使い方の絵には書いていない（同僚には見せない機能）。
- 使い方（！）はタブごと：`HELP.make / linen / full / out`。画面に小さい字の説明は置かない。

## 隠している機能（使う前に必要なこと）
- クラウド：`CLOUD_URL` は空（index.html と tms-ext/background.js）。二条城用のスプレッドシートを `cloud/设置步骤.md` のとおりに作って URL を入れる。四条堀川の URL を入れるとデータが混ざる。
- TMS拡張 v3.2（`background` 権限で、窓を全部閉じてもトレイで動く）：`autoRead()` が chrome.alarms（毎時50分）で裏のタブから一覧を読み、`chrome.storage.local` の `d:日付`・`st` にためる。ページは `MAKEHYO_TMS_PULL` / `STORE` / `NEW` で受け取り（`storeTake`）、過ぎた日は `X2.hist` に移る。手で押す「データ更新」は今までどおり（自動の途中なら自動を止めて先に読む）。
  - 過ぎた日の一覧は、チェックアウトした予約が一覧（RESV・C/IN）から消えるので読み直せない、という前提でためている。
  - 偽の TMS ページで確認しただけ。二条城の本物の TMS の画面・ログインの切れ方は**未検証**。
  - ログインは本人がする。拡張は ID・パスワードに触らない。
- リネン発注：数の式は「全部シングルベッド」に直したが、発注単位・固定数・納品の流れは四条堀川のまま（未確認）。発注書の店名の○は「二条城前駅」（陳さんに確認済み）。

## Windows プログラム（app/）
店のパソコンで使う Electron のプログラム。**このリポジトリの index.html をそのまま中に入れて出す**（ユーザーの希望：ページ全体をプログラムにする）。ページを直せばプログラムも同じになる。拡張機能の代わりに、裏で TMS を1時間ごとに読む。
- ページは `app://meiku/` で開く（`src/page.js`）。店の表はこの住所の localStorage にあるので、**住所を変えない**。GitHub Pages の表とは別。
- ページとのやり取りは拡張機能と同じ `MAKEHYO_*`（`src/preload.js`）。`<html>` に `data-tms-ext` を付けて、拡張機能 v3.2 があるのと同じに見せる。ページ側でプログラム専用なのは `APP`（`appApi`）を使う所だけ：印刷・「管理」ボタン・文言。
- 印刷：`doPrint` が紙の HTML（同じCSS）を渡し、`src/print.js` が見本とプリンターの選択を出して印刷する。Electron の `window.print()` には見本が出ないため。
- TMS の読み方は拡張機能と同じ（`src/read-in-page.js` は `tms-ext/background.js` の `readInPage` の写し）。見えないウィンドウで読む。ログインは本人が TMS の画面でする。ID・パスワード・お客様の名前には触らない。
- ログインしたばかりだと、予約検索の住所を開いてもトップページに戻される（2026-12-22 四条堀川の写真から）。`enterSearch` がトップページの BOOKING SEARCH を押してから開き直す。Chrome は普段から予約検索を使っているので、拡張機能では起きなかったと考えている（推測）。失敗したときの場所・題名は「記録」に出る。
- TMS の期限のない cookie は、読み終わるたびに30日残す形で書き直す（`keepLogin`）。残さないと、自動更新で再起動するたびにログインが切れる。
- データ：`%APPDATA%\MeikuHyo` の `days.json`・`status.json`・`log.json`・`boot.json`。`Store` の "days" / "log" イベントが、次の段階（Google の表・スマホとの同期・操作の記録）のつなぎ目。
- 管理（SPIアイコンを5回 → 右上「管理」）：ログイン・ログアウト・更新・前の版に戻す・終了・記録。兼職の人が押さないように、ふだんの画面には出さない（ユーザーの希望）。PIN はまだない。
- 版：`app/package.json` の version は使わない。`.github/workflows/app.yml` が `0.1.<実行番号>` を付け、main に入ると Releases（`app-v0.1.N`）に出す。プログラムは Releases の **latest** を見るので、このリポジトリでほかの Release を latest にしない。Release を消すと、その版には戻せなくなる。
- 前の版に戻すと、戻す前の版は `boot.json` の `skip` に入り、それより新しい版が出るまで自動では入れない。
- `src/boot.js`：起動して1分もたずに落ちることが3回続いたら、4回目に、直った新しい版か前に動いた版を入れる。`boot.js`・`updater.js`・`core.js`・`files.js`・`config.js` が壊れると働かないので、小さく保つ。
- テスト：`cd app && npm ci && node node_modules/electron/install.js`、`npm test`、`xvfb-run -a npm run e2e`（にせの TMS）。`npm run e2e:update` は本物のインストーラーで更新・戻し・印刷を通す（Actions の Windows だけ）。
- Chrome と同時に同じ TMS にログインしても、Chrome は切れない（2026-12-22 ユーザー確認）。
- **未検証**：`enterSearch` を入れたあとの本物の TMS での読み取り、ログインが何時間もつか、店のプリンター。

## 作業の注意
- 読み取りに失敗したら `retry` アラームで10分後にやり直す（続けて5回まで。6時をまたぐときは2分後）。記録は `chrome.storage.local` の `log`（7日分）。ページの「最終取込」を押すと見られる。
- 見本データ（`DEMO`）：sessionStorage の印が "3"／"4" のとき。localStorage のキーに `-demo` を付けて本物と分け、拡張機能・クラウド・`storeTake` は止める。
- 画面の決まり（v1.7）：OUT清掃＝濃い色、空室＝点線だけ、部屋にはタイプ（トA など、`TLAB`）を必ず出す。角は8px、塗りつぶしのボタンは「印刷」だけ。ボタンを画面の下に固定しない（iPhone のアドレスバーとぶつかる。陳さんの希望で v1.7.4 でやめた）。画面用のCSSはPDFにも入るので、印刷用のクラス名とぶつけない。
- 画面を直すときは smooth-table-motion・modern-web-guidance・frontend-design の3つの skill を使う（ユーザーの希望）。色の決まりは上のとおり。
- 動き：script の先頭にまとめてある（`rollTo`・`reveal`・`openSheet`/`closeSheet`・`flipStaffs`）。小窓は `.sht` で、`close()` を直接呼ばず `closeSheet()`。
- 印刷用の中身は `printSoon()` で少しあとに作る。印刷の処理の前には必ず `printNow()`。
- 1ファイル・ライブラリなしを保つ。印刷は A4 縦・白黒。
- 変えたら `APP_VER` と CHANGELOG.md を直す。
