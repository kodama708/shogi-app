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
  return follow(steps, p, move, me, await analyze(S.toSfen(p), ms));
}

// 研究：局面 pos そのものを調べて、点数とおすすめの手順（steps の先頭がおすすめ）にする
export async function studyPosition(pos, prevMove, me, analyze, ms) {
  const r = await analyze(S.toSfen(pos), ms);
  return r && follow([], pos, prevMove, me, r);
}

// エンジンの返事 r を、手順 steps の続きと、me の側から見た点数にする
function follow(steps, p, prev, me, r) {
  const sign = p.turn === me ? 1 : -1;
  for (const u of r.pv) {
    if (steps.length >= SHOW) break;
    const m = moveFromUsi(p, u);
    if (!m) break;
    steps.push({ pos: p, move: m, text: S.moveToKifu(p, m, prev) });
    p = S.applyMove(p, m);
    prev = m;
  }
  const mate = r.mate && { win: r.mate.win === (sign === 1), plies: r.mate.plies };
  return { steps, end: p, score: mate ? (mate.win ? WIN : -WIN) : sign * r.cp, mate };
}

export function scoreText(r) {
  if (r.mate) return '詰み';
  return r.score > 0 ? `＋${r.score}` : r.score < 0 ? `−${-r.score}` : '0';
}

// 点数を言葉に。names：[点数の側, 相手] の呼び名
export function sideText(r, names = ['四間飛車', '居飛車']) {
  const who = names[r.score > 0 ? 0 : 1];
  if (r.mate) return `${who}の勝ち`;
  const a = Math.abs(r.score);
  if (a < 150) return 'ほぼ互角';
  if (a < 500) return `${who}が少しよい`;
  if (a < 1000) return `${who}がよい`;
  if (a < 2000) return `${who}が優勢`;
  return `${who}が勝ちそう`;
}

// 間違えた手と本の手の差。moverIsMe：答える側が四間飛車か（居飛車番の問題では false）
// best：比べる相手の呼び名（対局の振り返りでは「最善の手」）
export function verdict(wrong, book, moverIsMe, best = '本の手') {
  const d = (moverIsMe ? 1 : -1) * (book.score - wrong.score);
  if (d >= 1000) return `${best}のほうが、はっきりよいです。`;
  if (d >= 300) return `${best}のほうがよいです。`;
  if (d >= 100) return `${best}のほうが少しよいです。`;
  if (d > -100) return 'エンジンでは、ほとんど差がありません。';
  if (best !== '本の手') return '調べ直すと、あなたの手も悪くありません。';
  return 'エンジンでは、あなたの手のほうが高い点数です。本の狙いとは意見が分かれるところです。';
}
