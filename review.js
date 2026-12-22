// 本の復習の決まり（画面とは別。テストからも使う）
import * as S from './shogi.js';
import { toUsi } from './memo.js';

export const WEIGHT = { unseen: 10, lastWrong: 8, learning: 4, learned: 1 };

export const userColor = (tree) => (tree.side === 'gote' ? S.GOTE : S.SENTE);

// 出題する枝（失敗例の先は数えない）。枝 = 行き止まりの手の番号
export function leavesOf(nodes) {
  const out = [];
  const walk = (ns, path) => {
    for (const n of ns) {
      if (n.kind === 'mistake') continue;
      const p = [...path, n];
      const kids = (n.children || []).filter((k) => k.kind !== 'mistake');
      if (kids.length === 0) out.push({ leaf: n.id, path: p });
      else walk(kids, p);
    }
  };
  walk(nodes, []);
  return out;
}

// 章の始まりの局面。ふつうの章は初期局面の1つだけ、問題図から始める章は問題ごとに1つ
export function startsOf(tree) {
  if (!tree.starts) return [{ name: null, last: null, lastTo: null, pos: S.initialPosition(), root: tree.root }];
  return tree.starts.map((s) => ({ name: s.name, last: s.last, lastTo: s.lastTo, pos: S.fromSfen(s.sfen), root: s.root }));
}

// 章のすべての枝（どの局面から始まるかつき）
export function chapterLeaves(tree) {
  return startsOf(tree).flatMap((start) => leavesOf(start.root).map((l) => ({ ...l, start })));
}

// 記録から、枝ごとの状態を数え直す
export function aggregate(records, learnedAfter = 3) {
  const stats = new Map();
  const sorted = [...records].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const r of sorted) {
    const key = `${r.chapter}#${r.leaf}`;
    const s = stats.get(key) || { runs: 0, cleanStreak: 0, learned: false, lastClean: null, lastAt: null };
    s.runs++;
    s.cleanStreak = r.clean ? s.cleanStreak + 1 : 0;
    s.learned = s.cleanStreak >= learnedAfter;
    s.lastClean = !!r.clean;
    s.lastAt = r.at;
    stats.set(key, s);
  }
  return stats;
}

export function leafState(stat) {
  if (!stat || stat.runs === 0) return 'unseen';
  if (stat.learned) return 'learned';
  if (!stat.lastClean) return 'lastWrong';
  return 'learning';
}

export function pickLeaf(leaves, stats, chapterKey, rng = Math.random) {
  if (leaves.length === 0) return null;
  const ws = leaves.map((l) => WEIGHT[leafState(stats.get(`${chapterKey}#${l.leaf}`))]);
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < leaves.length; i++) {
    r -= ws[i];
    if (r < 0) return leaves[i];
  }
  return leaves[leaves.length - 1];
}

export function chapterSummary(tree, chapterKey, stats) {
  const ls = chapterLeaves(tree);
  const count = { unseen: 0, lastWrong: 0, learning: 0, learned: 0 };
  for (const l of ls) count[leafState(stats.get(`${chapterKey}#${l.leaf}`))]++;
  return { total: ls.length, ...count };
}

// 手順の木の手（usi）を、その局面の実際の手にする
export function moveFromUsi(pos, usi) {
  return S.legalMoves(pos).find((m) => toUsi(m) === usi) || null;
}

// 1回ぶんの出題を進める係。画面はこれを呼んで、返ってきたことを見せる。
export class Session {
  constructor(tree, chapterKey, stats, rng = Math.random) {
    this.tree = tree;
    this.key = chapterKey;
    this.stats = stats;
    this.rng = rng;
    this.me = userColor(tree);
    this.target = pickLeaf(chapterLeaves(tree), stats, chapterKey, rng);
    this.start = this.target.start;
    this.pos = this.start.pos;
    this.kids = this.start.root; // 今の局面から次に指せる本の手
    this.history = [];           // { pos（指す前）, move, node }
    this.results = [];           // { id, tries, ok }
    this.tries = 0;
    this.done = false;
  }

  get lastMove() { return this.history.length ? this.history[this.history.length - 1].move : null; }
  get myTurn() { return !this.done && this.pos.turn === this.me; }
  goodKids() { return this.kids.filter((k) => k.kind !== 'mistake'); }

  _play(node) {
    const move = moveFromUsi(this.pos, node.usi);
    if (!move) throw new Error(`本の手 ${node.kifu} がこの局面で指せない（データの誤り）`);
    this.history.push({ pos: this.pos, move, node });
    this.pos = S.applyMove(this.pos, move);
    this.kids = node.children || [];
    if (this.goodKids().length === 0) this.done = true;
    return { move, node };
  }

  // 相手の番：狙っている枝に向かう手を指す
  opponentMove() {
    const good = this.goodKids();
    const inTarget = this.target && good.find((k) => this.target.path.some((p) => p.id === k.id));
    let node = inTarget;
    if (!node) {
      // 狙いから外れていたら、ここから先の枝で選び直す
      this.target = pickLeaf(leavesOf(good), this.stats, this.key, this.rng);
      node = good.find((k) => this.target.path[0].id === k.id);
    }
    return this._play(node);
  }

  // 自分の番：答えを確かめる
  // 返り値 { result: 'correct' | 'retry' | 'reveal', node?, refute? }
  answer(move) {
    const usi = toUsi(move);
    const hit = this.kids.find((k) => k.usi === usi);
    if (hit && hit.kind !== 'mistake') {
      this.results.push({ id: hit.id, tries: this.tries + 1, ok: this.tries === 0 });
      this.tries = 0;
      this._play(hit);
      return { result: 'correct', node: hit };
    }
    this.tries++;
    const refute = hit && hit.kind === 'mistake' ? mistakeLine(hit) : null;
    if (this.tries === 1) return { result: 'retry', refute };
    return { result: 'reveal', refute, node: this.correctNode() };
  }

  // 2回間違えたあと：正解を指して進める
  playCorrect() {
    const node = this.correctNode();
    this.results.push({ id: node.id, tries: this.tries, ok: false });
    this.tries = 0;
    return this._play(node);
  }

  // 正解（狙っている枝の手を優先）
  correctNode() {
    const good = this.goodKids();
    return good.find((k) => this.target && this.target.path.some((p) => p.id === k.id)) || good[0];
  }

  record(now = new Date()) {
    const leaf = this.history[this.history.length - 1].node.id;
    return {
      version: 1,
      at: now.toISOString(),
      chapter: this.key,
      leaf,
      clean: this.results.every((r) => r.ok),
      moves: this.results,
    };
  }
}

// 失敗例の手と、そのあとの咎め方（本線をたどる）
export function mistakeLine(node) {
  const out = [node];
  let n = node;
  while (n.children && n.children.length) {
    n = n.children[0];
    out.push(n);
  }
  return out;
}
