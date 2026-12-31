# 灯下対局（shogi-app）

自分用の将棋アプリ（本の復習・エンジンとの対局と振り返り・手の比較）。GPLv3（LICENSE.md）。

本の手順と解答記録は、このリポジトリには入っていない（非公開の shogi-data にある）。

## 使っているほかの人のプログラム

- `engine/`：将棋エンジン「やねうら王」のブラウザ版。npm の @mizarjp/yaneuraou.k-p 7.6.3-alpha.0 を変更せずに置いたもの。GPLv3
  - ソース：https://github.com/mizar/YaneuraOu.wasm （c9c34f240f89b611ca34060466e61220b0d3180c）
  - 元のエンジン：https://github.com/yaneurao/YaneuraOu
  - 内蔵の評価関数：SuishoPetite（たややん＠水匠）

## エンジンを動かすための設定

- `sw.js` と `isolate.js`：エンジンに要るヘッダーを足す。最初の1回だけページを読み込み直す
- 通信できる先は、このページと api.github.com だけにしてある（index.html と sw.js の Content-Security-Policy）

## 対局の振り返り

- 形勢はエンジンで全局面を調べ、勝ちやすさが大きく下がった手を3つまで選ぶ（`app.js` の reviewGame、`play.js` の bigDrops）
- 理由の文は `explain.js`。読み筋をたどって駒の損得を数え、確かめられることだけを書く

## 絵（art/）

- 背景・駒・盤の木目は Gemini で描いたものを、切り抜き・色合わせして使っている。持ち駒の台はコードで描いた
- `pieces.webp` は駒14種類×2向き（上の段が手前の人、下の段が向かいの人）。並び順は `board.js` の ART
- `home_pieces.webp` はホームの盤に並べる、斜めから見た駒（並び順は `pieces.webp` と同じ）。上の段が手前の人の駒、下の段が向かいの人の駒。成り駒は、斜めの駒に赤い字の面を重ねて作った。置く位置と大きさは `home.js` が計算する
- `icon-180.png` はホーム画面のアイコン。Gemini で描いた「玉将」に、左上からの灯りを足した
