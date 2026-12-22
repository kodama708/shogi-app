# エンジンの動作確認ページ

将棋エンジンが iPhone のブラウザで動くか、どれくらいの速さかを確かめるためのページ。アプリ本体からは使っていない。

このフォルダ（engine-test/）は GPLv3 で配布する。含まれる他の人のプログラム：

| ファイル | 元 | 利用条件 |
|---|---|---|
| yaneuraou.k-p.js / .wasm / .worker.js（変更なし） | npm の @mizarjp/yaneuraou.k-p 7.6.3-alpha.0。ソース：https://github.com/mizar/YaneuraOu.wasm の c9c34f240f89b611ca34060466e61220b0d3180c（元のエンジン：https://github.com/yaneurao/YaneuraOu ）。評価関数 SuishoPetite（たややん＠水匠）を内蔵 | GPLv3（LICENSE-YaneuraOu-GPLv3.md） |
| coi-serviceworker.js（変更なし） | npm の coi-serviceworker 0.1.7。https://github.com/gzuidhof/coi-serviceworker | MIT（LICENSE-coi-serviceworker-MIT.txt） |

- coi-serviceworker が効くのはこのフォルダの中だけで、アプリ本体には影響しない
- ページは外への通信を禁止している（index.html の Content-Security-Policy）。同じ住所のアプリに保存してある鍵を、外へ送れないようにするため
- 本の局面は使わない（このリポジトリは公開なので）
