# 試し版（夜の対局室）

盤の画面の見た目を新しくした試し版。https://kodama708.github.io/shogi-app/trial/

- 今のアプリ（1つ上のフォルダ）は変えていない。ルール・復習・エンジンは、1つ上のファイルをそのまま読み込む
- ここにあるのは、見た目に関わる index.html・style.css・board.js・app.js と、置き場所の違う engine.js・data.js・isolate.js だけ
- 対局の続きと「前の対局」は、今のアプリと別に保存する（data.js の LS）。鍵・本の章・解答記録は同じ物を使い、同じ shogi-data に送る
- 絵（art/）：背景・駒・盤は Gemini で描いたものを、切り抜き・色合わせして使っている。pieces.webp の並び順は board.js の ART
