// 本の復習の決まり（画面とは別。テストからも使う）
import * as S from './shogi.js';
import { toUsi } from './memo.js';

export const WEIGHT = { unseen: 10, lastWrong: 8, learning: 4, learned: 1 };

export const userColor = (tree) => (tree.side === 'gote' ? S.GOTE : S.SENTE);

// 居飛車番の問題の答えになっている手
export const isQuiz = (n) => !!n.quiz && n.kind !== 'mistake';

// 出題する枝。枝 = 行き止まりの手の番号
// 失敗例の先はふつう数えないが、その先に居飛車番の問題があるときは枝に入れる
// （アプリが失敗例の手を代わりに指してから出題する）。inMistake = すでに失敗例の先にいるか
export function leavesOf(nodes, inMistake = false) {
  const out = [];
  // quizSeen：最後に失敗例へ入ってから、居飛車番の問題を通ったか
  const walk = (ns, path, zone, quizSeen) => {
    for (const n of ns) {
      const enter = n.kind === 'mistake';
      const z = zone || enter;
      const q = enter ? false : quizSeen || isQuiz(n);
      const p = [...path, n];
      const kids = n.children || [];
      if (!kids.some((k) => k.kind !== 'mistake') && (!z || q)) out.push({ leaf: n.id, path: p });
      walk(kids, p, z, q);
    }
  };
  walk(nodes, [], inMistake, inMistake);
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
// 出題するのは、四間飛車側の手と、居飛車番の問題の手。ほかの手はアプリが指す（autoMove）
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
    this.inMistake = false;      // 居飛車番の問題のために、失敗例の先へ入っているか
    this.done = false;
    this.passedQ = [];           // ここまでに通った本の問題番号
    this.missedQ = [];           // 1回目で正解できなかった問題番号
    this.wrongMoves = [];        // 今の問題で指した間違い（同じ手は1つ）
    this.misses = [];            // 間違えた問題：{ q, pos, prev, wrong: [手], book: 手, bookText, mine }
  }

  // 今の局面で答えを聞いている本の問題番号（なければ null）。
  // 本の別解（番号のない手）を狙っている枝でも、同じ局面の答えについている番号を使う
  questionHere() {
    const next = this.nextNode();
    if (next?.q) return next.q;
    const turnMine = this.pos.turn === this.me;
    return this.kids.find((k) => k.q && (turnMine || (k.quiz && next?.quiz)))?.q ?? null;
  }

  // 本の問題の流れ（通った番号と、今聞いている番号）。最後が今の問題
  get questionTrail() {
    const now = this.myTurn ? this.questionHere() : null;
    return now && now !== this.passedQ[this.passedQ.length - 1] ? [...this.passedQ, now] : this.passedQ;
  }

  // 1手進むときに、その局面の問題番号を控える
  _noteQuestion(node) {
    const q = node.q ?? this.questionHere();
    if (q && q !== this.passedQ[this.passedQ.length - 1]) this.passedQ.push(q);
  }
  // 答えが決まったときに、間違えた手と本の手を控える（「なぜ？」で使う）
  _closeMiss(node) {
    if (!this.wrongMoves.length) return;
    const t = this.questionTrail;
    this.misses.push({
      q: t[t.length - 1] ?? null, no: this.history.length + 1, pos: this.pos,
      prev: this.lastMove || (this.start.lastTo != null ? { to: this.start.lastTo } : null),
      wrong: this.wrongMoves, book: moveFromUsi(this.pos, node.usi), mine: this.pos.turn === this.me,
    });
    this.wrongMoves = [];
  }
  _noteMiss() {
    const t = this.questionTrail;
    const q = t[t.length - 1];
    if (q && !this.missedQ.includes(q)) this.missedQ.push(q);
  }

  get lastMove() { return this.history.length ? this.history[this.history.length - 1].move : null; }
  goodKids() { return this.kids.filter((k) => k.kind !== 'mistake'); }

  // 狙っている枝の、次の手
  nextNode() { return this.kids.find((k) => this.target.path.some((p) => p.id === k.id)) || null; }

  // 居飛車番の問題の番か
  get quizTurn() { return !this.done && this.pos.turn !== this.me && isQuiz(this.nextNode()); }
  // 答える番か（四間飛車側の番、または居飛車番の問題）
  get myTurn() {
    if (this.done) return false;
    if (this.pos.turn !== this.me) return this.quizTurn;
    return !this.inMistake && this.nextNode().kind !== 'mistake';
  }

  _play(node) {
    const move = moveFromUsi(this.pos, node.usi);
    if (!move) throw new Error(`本の手 ${node.kifu} がこの局面で指せない（データの誤り）`);
    this._noteQuestion(node);
    this.history.push({ pos: this.pos, move, node });
    this.pos = S.applyMove(this.pos, move);
    this.kids = node.children || [];
    if (node.kind === 'mistake') this.inMistake = true;
    if (node.id === this.target.leaf) this.done = true;
    else if (!this.nextNode()) {
      // 狙いから外れたら、ここから先の枝で選び直す
      const rest = leavesOf(this.kids, this.inMistake);
      if (rest.length && this.goodKids().length) this.target = pickLeaf(rest, this.stats, this.key, this.rng);
      else this.done = true;
    }
    return { move, node };
  }

  // 答える番でないとき：狙っている枝に向かう手をアプリが指す
  // mistake: true なら、居飛車番の問題のために失敗例の手を指した
  autoMove() {
    const r = this._play(this.nextNode());
    return { ...r, mistake: r.node.kind === 'mistake' };
  }

  // 答えを確かめる
  // 返り値 { result: 'correct' | 'retry' | 'reveal', node?, refute?, other? }
  // other: 居飛車番の問題で、本のほかの手順に出てくる手（答えではない）を指した
  answer(move) {
    const quiz = this.quizTurn;
    const usi = toUsi(move);
    const hit = this.kids.find((k) => k.usi === usi);
    if (hit && (quiz ? isQuiz(hit) : hit.kind !== 'mistake')) {
      this.results.push({ id: hit.id, tries: this.tries + 1, ok: this.tries === 0 });
      this.tries = 0;
      this._closeMiss(hit);
      this._play(hit);
      return { result: 'correct', node: hit };
    }
    this._noteMiss();
    if (!this.wrongMoves.some((m) => toUsi(m) === usi)) this.wrongMoves.push(move);
    this.tries++;
    const refute = hit && hit.kind === 'mistake' ? mistakeLine(hit) : null;
    const other = !!hit && hit.kind !== 'mistake';
    if (this.tries === 1) return { result: 'retry', refute, other };
    return { result: 'reveal', refute, other, node: this.correctNode() };
  }

  // 2回間違えたあと：正解を指して進める
  playCorrect() {
    const node = this.correctNode();
    this.results.push({ id: node.id, tries: this.tries, ok: false });
    this.tries = 0;
    this._closeMiss(node);
    return this._play(node);
  }

  // 正解（答える番のときは、狙っている枝の次の手）
  correctNode() { return this.nextNode(); }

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
