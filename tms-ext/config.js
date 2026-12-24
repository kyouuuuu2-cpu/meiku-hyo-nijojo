// 引っ越しのときに直す場所。メイク表のページの住所はここと manifest.json の content_scripts → matches の2か所だけ
// （Firebase のつなぎ先はコードに書かない。設定画面で入れる）
const PAGE = "https://kyouuuuu2-cpu.github.io/meiku-hyo-nijojo/";
// 設定画面を開くための番号（陳さんの希望、v3.9）。リポジトリは公開なので、だれでも調べられる。うっかり触るのを防ぐためだけのもの
const PIN = "999";
