// ホームの盤：畳の上の盤を斜めから見た絵。局面 pos の駒を、遠近に合わせて並べる（見るだけ）
import * as S from './shogi.js';
import { ART } from './board.js?v=5';

// 絵の寸法（幅 393 の画面を基準にした値。style.css の .scene と合わせる）
const SQ = 36, RANK = 39.6;           // 盤の1マス
const TILT = (42 * Math.PI) / 180;    // 盤の傾き
const EYE = 760, EYE_Y = 130.5;       // 目までの距離と高さ
const FOOT = 264;                     // 盤の手前の縁の位置
export const SCENE = { w: 393, h: 318 };
// 駒の幅（1マスに対する割合）。絵（art/home_pieces.webp）は、駒の幅 1 に対して横 300/271、縦 282/271、足もとは上から 270/282 の所
const WIDTH = { K: 0.9, R: 0.89, B: 0.89, G: 0.87, S: 0.87, N: 0.84, L: 0.81, P: 0.78 };

// 盤の上の点（u：左から、v：手前の縁から奥へ）が、画面のどこに、どの大きさで見えるか
function project(u, v) {
  const k = EYE / (EYE + v * Math.sin(TILT));
  return { x: SCENE.w / 2 + (u - 4.5 * SQ) * k, y: EYE_Y + (FOOT - v * Math.cos(TILT) - EYE_Y) * k, k };
}

export function drawHomeBoard(box, pos, bottom = S.SENTE) {
  const pieces = [];
  for (let d = 0; d < 81; d++) { // 奥の段から順に描く（手前の駒が上に重なる）
    const p = pos.board[bottom === S.SENTE ? d : 80 - d];
    if (!p) continue;
    const w = WIDTH[p.t.replace('+', '')] * SQ;
    const at = project(SQ * ((d % 9) + 0.5), 2 + RANK * (8 - Math.floor(d / 9)) + (RANK - w * 1.148) / 2);
    const e = document.createElement('i');
    const width = (w * at.k * 300) / 271, height = (width * 282) / 300;
    e.style.cssText = `left:${(at.x - width / 2).toFixed(2)}px;top:${(at.y - (height * 270) / 282).toFixed(2)}px;width:${width.toFixed(2)}px;height:${height.toFixed(2)}px;`
      + `background-position:${(ART.indexOf(p.t) / (ART.length - 1)) * 100}% ${p.c === bottom ? 0 : 100}%`;
    pieces.push(e);
  }
  box.replaceChildren(...pieces);
}
