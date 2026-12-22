// 「なぜ？」：間違えた手と本の手を、エンジンの点数と読み筋で比べる（画面とは別。テストからも使う）
import * as S from './shogi.js';
import { moveFromUsi } from './review.js';

export const THINK_MS = 2500;
const SHOW = 10; // 読み筋を見せる手数（最初の手を含む）
const WIN = 30000;

// 局面 pos で move を指したあとを調べて、四間飛車側から見た点数と、その先の手順にする
// analyze(sfen, ms) は手番の側から見た点数を返す
export async function studyMove(pos, prevMove, move, me, analyze, ms = THINK_MS) {
  const steps = [];
  const push = (p, m, prev) => {
    steps.push({ pos: p, move: m, text: S.moveToKifu(p, m, prev) });
    return S.applyMove(p, m);
  };
  const mover = pos.turn;
  let p = push(pos, move, prevMove);
  if (S.legalMoves(p).length === 0) {
    return { steps, end: p, score: mover === me ? WIN : -WIN, mate: { win: mover === me, plies: 1 } };
  }
  const r = await analyze(S.toSfen(p), ms);
  const sign = p.turn === me ? 1 : -1;
  let prev = move;
  for (const u of r.pv) {
    if (steps.length >= SHOW) break;
    const m = moveFromUsi(p, u);
    if (!m) break;
    p = push(p, m, prev);
    prev = m;
  }
  const mate = r.mate && { win: r.mate.win === (sign === 1), plies: r.mate.plies };
  return { steps, end: p, score: mate ? (mate.win ? WIN : -WIN) : sign * r.cp, mate };
}

export function scoreText(r) {
  if (r.mate) return '詰み';
  return r.score > 0 ? `＋${r.score}` : r.score < 0 ? `−${-r.score}` : '0';
}

// 点数を言葉に。四間飛車側から見たもの
export function sideText(r) {
  const who = r.score > 0 ? '四間飛車' : '居飛車';
  if (r.mate) return `${who}の勝ち`;
  const a = Math.abs(r.score);
  if (a < 150) return 'ほぼ互角';
  if (a < 500) return `${who}が少しよい`;
  if (a < 1000) return `${who}がよい`;
  if (a < 2000) return `${who}が優勢`;
  return `${who}が勝ちそう`;
}

// 間違えた手と本の手の差。moverIsMe：答える側が四間飛車か（居飛車番の問題では false）
export function verdict(wrong, book, moverIsMe) {
  const d = (moverIsMe ? 1 : -1) * (book.score - wrong.score);
  if (d >= 1000) return '本の手のほうが、はっきりよいです。';
  if (d >= 300) return '本の手のほうがよいです。';
  if (d >= 100) return '本の手のほうが少しよいです。';
  if (d > -100) return 'エンジンでは、ほとんど差がありません。';
  return 'エンジンでは、あなたの手のほうが高い点数です。本の狙いとは意見が分かれるところです。';
}
