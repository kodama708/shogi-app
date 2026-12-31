// 対局の決まり（画面とは別。テストからも使う）
import * as S from './shogi.js';
import { toUsi } from './memo.js';
import { moveFromUsi, userColor } from './review.js';

// ================= 強さ =================
// nodes：読む局面の数／lines：点数をつける候補手の数
// spread：最善から少し劣る手をどれくらい選ぶか（点）／limit：これより悪い手は選ばない（点）
// sees：この手数までの詰みは必ず見つける／miss：それより長い詰みを見逃す割合
// 3 をぴよ将棋の初段くらいに置くつもりの見当の値。指した感想と games/ の棋譜で直す
// 2026-12-31：実際に指して「弱すぎる」とのことで作り直した（前の3は、300点以上損する手が100手に約12回。今の3は約2回）
// 段どうしの対局：3は2に34勝8敗、4は3に22勝9敗、5は4に13勝3敗1分
export const LADDER = 2; // 段の作りの版。同じ「強さ3」でも中身が違うので、棋譜に残す（前の版の棋譜にはない）
export const LEVELS = [
  { id: 1, name: 'やさしい', nodes: 14000, lines: 7, spread: 85, limit: 340, sees: 5, miss: 0.3 },
  { id: 2, name: '少しやさしい', nodes: 22000, lines: 6, spread: 68, limit: 300, sees: 9, miss: 0.1 },
  { id: 3, name: 'ふつう', nodes: 30000, lines: 5, spread: 40, limit: 180, sees: 7, miss: 0.2 },
  { id: 4, name: '少し強い', nodes: 45000, lines: 4, spread: 28, limit: 135, sees: 9, miss: 0.1 },
  { id: 5, name: '強い', nodes: 70000, lines: 3, spread: 16, limit: 90, sees: 11, miss: 0.05 },
  { id: 6, name: '本気', ms: 3000, lines: 1, spread: 0, limit: 0, sees: 99, miss: 0 },
];
export const levelOf = (id) => LEVELS.find((l) => l.id === id) || LEVELS[2];

// 差がついた局面では、点数の差を小さく見る（＋2000 と ＋2300 はほとんど同じ）
const soft = (cp) => 1500 * Math.tanh(cp / 1500);

// 候補手から1つ選ぶ。cands: [{ usi, cp, mate: { win, plies } | null }]（よい順。点数は指す側から）
export function chooseMove(cands, level, rng = Math.random) {
  if (!cands.length) return null;
  const wins = cands.filter((c) => c.mate?.win);
  const plain = cands.filter((c) => !c.mate);
  if (wins.length) {
    const best = wins.reduce((a, c) => ((c.mate.plies ?? 99) < (a.mate.plies ?? 99) ? c : a));
    const seen = (best.mate.plies ?? 99) <= level.sees || rng() >= level.miss;
    if (seen || !plain.length) return best;
  }
  if (!plain.length) return cands[0]; // どれを指しても詰まされる
  const top = Math.max(...plain.map((c) => c.cp));
  const ok = plain.map((c) => ({ c, loss: soft(top) - soft(c.cp), raw: top - c.cp }))
    .filter((x) => x.raw === 0 || (x.loss <= level.limit && x.raw <= level.limit * 2));
  if (!level.spread) return ok.find((x) => x.raw === 0).c;
  const ws = ok.map((x) => Math.exp(-x.loss / level.spread));
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ok.length; i++) { r -= ws[i]; if (r < 0) return ok[i].c; }
  return ok[0].c;
}

// ================= 終局 =================

export const MAX_MOVES = 320;
const keyOf = (pos) => S.toSfen(pos).split(' ').slice(0, 3).join(' ');

// 終わっていれば { winner: 0|1|null, reason }。history: [{ pos（指す前）, move }]、pos: 今の局面
export function gameEnd(history, pos) {
  if (S.legalMoves(pos).length === 0) return { winner: 1 - pos.turn, reason: S.inCheck(pos) ? '詰み' : '指せる手なし' };
  const all = [...history.map((h) => h.pos), pos];
  const now = keyOf(pos);
  const same = all.flatMap((p, i) => (p.turn === pos.turn && keyOf(p) === now ? [i] : []));
  if (same.length >= 4) {
    // 同じ局面が4回：その間ずっと王手をかけていた側の負け。どちらでもなければ引き分け
    const span = all.slice(same[same.length - 4] + 1);
    for (const c of [S.SENTE, S.GOTE]) {
      const checked = span.filter((p) => p.turn === c);
      if (checked.length && checked.every((p) => S.inCheck(p))) return { winner: c, reason: '連続王手の千日手' };
    }
    return { winner: null, reason: '千日手' };
  }
  if (history.length >= MAX_MOVES) return { winner: null, reason: `${MAX_MOVES}手` };
  return null;
}

// ================= 本の形 =================

// 相手（居飛車）の形として選べる章。初手から始まる章だけ
export function openingChapters(books) {
  return Object.entries(books)
    .filter(([, t]) => !t.starts && userColor(t) === S.SENTE)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, t]) => ({ key, title: t.title, volume: t.volume, chapter: t.chapter }));
}

const isBad = (n) => n.kind === 'mistake';

// 局面 → 本の手。章ごとに作る。手順が前後しても同じ局面なら見つかる
// { moves: Map(局面 → [{ usi, mover, bad, weight, kifu }]), plan: 本線の相手側の駒組みの手 }
export function bookIndex(tree) {
  const moves = new Map();
  const leaves = (n) => (n.children.length ? n.children.reduce((a, c) => a + leaves(c), 0) : 1);
  const walk = (pos, nodes, lost) => {
    const k = keyOf(pos);
    if (nodes.length && !moves.has(k)) moves.set(k, []);
    const list = moves.get(k);
    for (const n of nodes) {
      const m = moveFromUsi(pos, n.usi);
      if (!m) continue;
      const bad = isBad(n);
      // lost：相手（居飛車）が本の失敗例を指したあと。そこから先は相手の手本にしない
      const old = list.find((x) => x.usi === n.usi);
      const w = leaves(n);
      if (old) { old.weight += w; old.bad = old.bad && bad; } else list.push({ usi: n.usi, mover: pos.turn, bad, weight: w, kifu: n.kifu, lost });
      walk(S.applyMove(pos, m), n.children, lost || (bad && pos.turn === S.GOTE));
    }
  };
  walk(S.initialPosition(), tree.root, false);

  // 本線で、最初に駒を取り合うまでの相手側の手
  const plan = [];
  let pos = S.initialPosition();
  let nodes = tree.root;
  while (nodes.length) {
    const n = nodes.find((x) => x.kind === 'main') || nodes.find((x) => !isBad(x));
    const m = n && moveFromUsi(pos, n.usi);
    if (!m || m.drop || pos.board[m.to]) break;
    if (pos.turn === S.GOTE) plan.push(n.usi);
    pos = S.applyMove(pos, m);
    nodes = n.children;
  }
  return { moves, plan };
}

export const PLAN_UNTIL = 32; // 本の駒組みをまねるのは、この手数まで

// 相手が指す本の手の候補（試す順）。main：選んだ章、others：ほかの章
// kind 'book'：本にある局面の手／'plan'：本にない局面で、本の駒組みの続きの手
export function openingMoves(main, others, pos, history, rng = Math.random) {
  const k = keyOf(pos);
  const from = (idx) => (idx.moves.get(k) || []).filter((x) => x.mover === pos.turn && !x.bad && !x.lost);
  let list = from(main);
  if (!list.length) list = others.flatMap(from);
  // 枝の多い手ほど選ばれやすい並びにする
  const book = list.map((x) => ({ usi: x.usi, kind: 'book', s: Math.pow(rng(), 1 / x.weight) })).sort((a, b) => b.s - a.s)
    .map(({ usi, kind }) => ({ usi, kind }));
  if (book.length || history.length >= PLAN_UNTIL) return book;
  const done = new Set(history.filter((h) => h.pos.turn === pos.turn).map((h) => toUsi(h.move)));
  const legal = new Set(S.legalMoves(pos).filter((m) => !m.drop && !pos.board[m.to]).map(toUsi));
  const next = main.plan.filter((u) => !done.has(u));
  return next.slice(0, 2).filter((u) => legal.has(u)).map((usi) => ({ usi, kind: 'plan' }));
}

// あなたが最初に本から外れた所。{ no, usi（指した手）, bad（本の失敗例か）, book: [本の手] }。外れていなければ null
export function leftBook(indexes, history, me) {
  for (let i = 0; i < history.length; i++) {
    const { pos, move } = history[i];
    const all = indexes.flatMap((x) => x.moves.get(keyOf(pos)) || []).filter((x) => x.mover === pos.turn && !x.lost);
    if (!all.length || pos.turn !== me) continue; // 本にない局面は飛ばす（手順が前後して、また本に戻ることもある）
    const good = all.filter((x) => !x.bad);
    if (!good.length) continue;
    const usi = toUsi(move);
    if (good.some((x) => x.usi === usi)) continue;
    return { no: i + 1, at: i, usi, bad: all.some((x) => x.usi === usi), book: [...new Set(good.map((x) => x.usi))] };
  }
  return null;
}

// ================= 振り返り =================

// 点数を勝ちやすさ（0〜1）に直す。同じ300点でも、互角のときの300点を重くみるため
export const winRate = (score) => 1 / (1 + Math.exp(-score / 600));
export const BIG_DROP = 0.1;

// scores：0手目から今までの点数（me の側から）。me の手のうち、勝ちやすさが大きく下がった手
export function bigDrops(history, scores, me, max = 3) {
  const out = [];
  history.forEach((h, i) => {
    if (h.pos.turn !== me || scores[i] == null || scores[i + 1] == null) return;
    const drop = winRate(scores[i]) - winRate(scores[i + 1]);
    if (drop >= BIG_DROP) out.push({ i, no: i + 1, before: scores[i], after: scores[i + 1], drop });
  });
  return out.sort((a, b) => b.drop - a.drop).slice(0, max).sort((a, b) => a.i - b.i);
}

// ざっと調べた点数から、長く調べ直す手を広めに拾う（ざっとの点数は揺れるので、ぎりぎりの所で落とさない）
// 相手が指したあとの点数が、自分が指した直後より低ければ、直後の点数のほうが甘かったとみる（相手の手で相手が損することはあっても、得はしないため）
export function suspects(history, scores, me, max = 6) {
  const out = [];
  history.forEach((h, i) => {
    if (h.pos.turn !== me || scores[i] == null || scores[i + 1] == null) return;
    const after = Math.min(scores[i + 1], scores[i + 2] ?? Infinity);
    const drop = winRate(scores[i]) - winRate(after);
    if (drop >= BIG_DROP / 2) out.push({ i, drop });
  });
  return out.sort((a, b) => b.drop - a.drop).slice(0, max).map((x) => x.i).sort((a, b) => a - b);
}

// ================= 保存 =================

// 手（usi の並び）から、画面で使う履歴を作り直す。指せない手があれば null
export function replay(usis) {
  let pos = S.initialPosition();
  const history = [];
  for (const u of usis) {
    const legal = S.legalMoves(pos);
    const move = legal.find((m) => toUsi(m) === u);
    if (!move) return null;
    history.push({ pos, move, text: S.moveToKifu(pos, move, history.at(-1)?.move, legal) });
    pos = S.applyMove(pos, move);
  }
  return { history, pos };
}
