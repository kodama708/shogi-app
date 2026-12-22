import * as S from '../shogi.js';
import { memoToTree } from '../memo.js';
import * as R from '../review.js';
let ok = 0, ng = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name, g.length > 90 ? '' : g); }
  else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
// 試し用（本の中身ではない）
const { tree } = memoToTree(`# 1巻 第1章 試し
四間飛車側: 先手
本線: ▲７六歩 △３四歩 ▲６六歩 △８四歩 ▲６八飛 △８五歩 ▲７七角
変化A（本線の4手目から）: △６二銀 ▲６八飛 △４二玉
失敗1（本線の5手目から）: ▲５六歩 △８五歩 ▲７七角 △８六歩
変化B（本線の5手目から）: ▲７八飛 △８五歩 ▲７七角`);
const leaves = R.leavesOf(tree.root);
check('枝は3本（失敗例の先は数えない）', leaves.length, 3);

// 記録の数え直し
const rec = (leaf, clean, at) => ({ chapter: 'vol1/01', leaf, clean, at });
const L = leaves.map(l => l.leaf);
const st = R.aggregate([rec(L[0],true,'1'), rec(L[0],true,'2'), rec(L[0],true,'3'), rec(L[1],true,'1'), rec(L[1],false,'2')]);
check('3回続けてノーミスで覚えた', R.leafState(st.get('vol1/01#'+L[0])), 'learned');
check('最後に間違えた', R.leafState(st.get('vol1/01#'+L[1])), 'lastWrong');
check('まだ通っていない', R.leafState(st.get('vol1/01#'+L[2])), 'unseen');
const st2 = R.aggregate([rec(L[0],true,'1'), rec(L[0],false,'2'), rec(L[0],true,'3'), rec(L[0],true,'4')]);
check('間違えたら数え直し（2回では覚えていない）', R.leafState(st2.get('vol1/01#'+L[0])), 'learning');
check('章のまとめ', R.chapterSummary(tree, 'vol1/01', st), { total: 3, unseen: 1, lastWrong: 1, learning: 0, learned: 1 });

// くじ引きの偏り：覚えた枝はあまり出ない
let seed = 1; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const cnt = {}; for (let i = 0; i < 3000; i++) { const l = R.pickLeaf(leaves, st, 'vol1/01', rng).leaf; cnt[l] = (cnt[l] || 0) + 1; }
check('出る割合（まだ>間違えた>覚えた）', cnt[L[2]] > cnt[L[1]] && cnt[L[1]] > cnt[L[0]] * 4, true);

// 通しで解く：全部正解
const play = (sess, answers) => {
  const log = [];
  while (!sess.done) {
    if (sess.myTurn) {
      const a = answers.shift();
      const m = R.moveFromUsi(sess.pos, a);
      const r = sess.answer(m);
      log.push(r.result + (r.refute ? '(咎め' + r.refute.length + '手)' : ''));
      if (r.result === 'reveal') sess.playCorrect();
    } else { log.push(sess.autoMove().node.kifu); }
  }
  return log;
};
{ const s = new R.Session(tree, 'vol1/01', new Map(), () => 0); // 先頭の枝（本線）を狙う
  const log = play(s, ['7g7f', '6g6f', '6i6h'.replace('6i6h','2h6h'), '8h7g']);
  check('本線を全部正解', log, ['correct','△３四歩','correct','△８四歩','correct','△８五歩','correct']);
  const r = s.record(new Date('2026-12-21T00:00:00Z'));
  check('記録', [r.chapter, r.leaf === L[0], r.clean, r.moves.length], ['vol1/01', true, true, 4]); }

// 変化の正解も正解（▲７八飛 も本に載っている）
{ const s = new R.Session(tree, 'vol1/01', new Map(), () => 0);
  const log = play(s, ['7g7f', '6g6f', '2h7h', '8h7g']);
  check('四間飛車側の変化も正解', log, ['correct','△３四歩','correct','△８四歩','correct','△８五歩','correct']);
  check('狙いが外れたら枝を選び直した', leaves.find(l => l.leaf === s.record().leaf).path.some(n => n.kifu === '▲７八飛'), true); }

// 失敗例 → やり直し → 正解（ノーミスではない）
{ const s = new R.Session(tree, 'vol1/01', new Map(), () => 0);
  const log = play(s, ['7g7f', '6g6f', '5g5f', '2h6h', '8h7g']);
  check('失敗例で咎めを見せてやり直し', log, ['correct','△３四歩','correct','△８四歩','retry(咎め4手)','correct','△８五歩','correct']);
  const r = s.record();
  check('やり直したらノーミスではない', [r.clean, r.moves.map(m => [m.tries, m.ok])], [false, [[1,true],[1,true],[2,false],[1,true]]]); }

// 2回間違えたら正解を見せる
{ const s = new R.Session(tree, 'vol1/01', new Map(), () => 0);
  const log = play(s, ['7g7f', '6g6f', '1g1f', '9g9f', '8h7g']);
  check('2回間違えたら正解を見せて進む', log, ['correct','△３四歩','correct','△８四歩','retry','reveal','△８五歩','correct']);
  check('見せた手は不正解として記録', s.results[2], { id: s.results[2].id, tries: 2, ok: false }); }

// 相手の分岐：狙った枝（変化A）に向かう
{ const target = leaves.findIndex(l => l.path.some(n => n.kifu === '△６二銀'));
  const s = new R.Session(tree, 'vol1/01', new Map(), () => (target + 0.5) / 3);
  const log = play(s, ['7g7f', '6g6f', '2h6h']);
  check('相手が変化Aへ', log, ['correct','△３四歩','correct','△６二銀','correct','△４二玉']); }

// ---- 居飛車番の問題（手順は自作。本の中身ではない） ----
{ const { tree: q } = memoToTree(`# 9巻 第9章 試し
四間飛車側: 先手
本線: ▲７六歩 △３四歩 ▲６六歩 △８四歩 ▲６八飛
変化A（本線の4手目から）: △４二玉{居飛車番} ▲６八飛
失敗1（本線の4手目から）: △６二玉 ▲６八飛
失敗2（本線の3手目から）: ▲２二角成 △同銀{居飛車番} ▲６八飛 △３三銀{居飛車番}
失敗3（本線の3手目から）: ▲９六歩 △８四歩`);
  const ls = R.leavesOf(q.root);
  check('居飛車番の問題がある失敗例の先だけ、枝に入る', ls.map((l) => l.path.map((n) => n.kifu).slice(2).join('')),
    ['▲６六歩△８四歩▲６八飛', '▲６六歩△４二玉▲６八飛', '▲２二角成△同　銀▲６八飛△３三銀']);
  const at = (i) => new R.Session(q, 'x', new Map(), () => (i + 0.5) / 3);
  { const s = at(0);
    check('居飛車番でない枝では相手の手として流れる', play(s, ['7g7f', '6g6f', '2h6h']), ['correct', '△３四歩', 'correct', '△８四歩', 'correct']); }
  { const s = at(1);
    check('居飛車番：別の手順の手 → 失敗例 → 答えを見せて進む', play(s, ['7g7f', '6g6f', '8c8d', '5a6b', '2h6h']),
      ['correct', '△３四歩', 'correct', 'retry', 'reveal(咎め2手)', 'correct']); }
  { const s = at(1); play({ get done() { return s.quizTurn; }, get myTurn() { return s.myTurn; }, get pos() { return s.pos; }, answer: (m) => s.answer(m), autoMove: () => s.autoMove() }, ['7g7f', '6g6f']);
    const r = s.answer(R.moveFromUsi(s.pos, '8c8d'));
    check('別の手順の手は「答えではない」', [r.result, r.other, r.refute], ['retry', true, null]);
    check('答えを見せるときは居飛車番の手', s.correctNode().kifu, '△４二玉');
    s.answer(R.moveFromUsi(s.pos, '5a4b'));
    check('やり直しの記録', s.results.at(-1).ok, false); }
  { const s = at(2); const log = [];
    const ans = ['7g7f', '3a2b', '2b3c'];
    while (!s.done) {
      if (s.myTurn) log.push((s.quizTurn ? '居' : '') + s.answer(R.moveFromUsi(s.pos, ans.shift())).result);
      else { const m = s.autoMove(); log.push(m.node.kifu + (m.mistake ? '(失敗例)' : '')); }
    }
    check('失敗例はアプリが指し、その先で居飛車番を出題', log, ['correct', '△３四歩', '▲２二角成(失敗例)', '居correct', '▲６八飛', '居correct']);
    check('ノーミスの記録', [s.record().clean, s.record().leaf === ls[2].leaf, s.results.length], [true, true, 3]); } }

// ---- 本の問題番号の流れ（手順は自作） ----
{ const { tree: q } = memoToTree(`# 9巻 第9章 試し
四間飛車側: 先手
本線: ▲７六歩{問1} △３四歩 ▲６六歩{問2} △８四歩 ▲６八飛{問3} △８五歩 ▲７七角
変化A（本線の5手目から）: ▲７八飛{問4} △８五歩 ▲７七角
変化B（本線の3手目から）: ▲７五歩 △８四歩 ▲７八飛
失敗1（本線の3手目から）: ▲２二角成 △同銀{居飛車番}{問5}`);
  const n = R.leavesOf(q.root).length;
  const at = (i) => new R.Session(q, 'x', new Map(), () => (i + 0.5) / n);
  const ans = (s, u) => s.answer(R.moveFromUsi(s.pos, u));
  { const s = at(0); const log = [s.questionTrail.join()];
    ans(s, '7g7f'); log.push(s.questionTrail.join()); s.autoMove(); log.push(s.questionTrail.join());
    ans(s, '6g6f'); s.autoMove(); log.push(s.questionTrail.join());
    ans(s, '2h6h'); s.autoMove(); log.push(s.questionTrail.join());
    check('問題の流れ（番号のない続きの手は同じ問題のまま）', log, ['1', '1', '1,2', '1,2,3', '1,2,3']); 
    ans(s, '1g1f'); check('まちがえた問題', s.missedQ, [3]); }
  { const s = at(1); ans(s, '7g7f'); s.autoMove(); ans(s, '6g6f'); s.autoMove();
    check('同じ局面に2問あるときは狙っている枝のほう', s.questionTrail, [1, 2, 4]); }
  { const s = at(2); ans(s, '7g7f'); s.autoMove(); check('番号のない別解の枝でも番号を出す', s.questionTrail, [1, 2]);
    ans(s, '7f7e'); check('別解を指しても流れに残る', s.questionTrail, [1, 2]); }
  { const s = at(3); ans(s, '7g7f'); s.autoMove(); s.autoMove(); check('居飛車番の問題番号', [s.quizTurn, s.questionTrail], [true, [1, 2, 5]]); }
  check('記録の形は変わらない', Object.keys((() => { const s = at(2); ans(s, '7g7f'); return s.record(); })()), ['version', 'at', 'chapter', 'leaf', 'clean', 'moves']); }

// 覚えた所を飛ばす
{ const B = { 'vol1/01': tree }; const one = () => 0; // 0 なら最初の枝
  const run = (o = {}) => { const s = new R.Session(tree, 'vol1/01', o.stats || new Map(), one, o); return s; };
  const solve = (at, bad = null) => { const s = run(); while (!s.done) { if (!s.myTurn) { s.autoMove(); continue; }
    const n = s.correctNode(); if (n.usi === bad) s.answer(S.legalMoves(s.pos).find((m) => !s.kids.some((k) => R.moveFromUsi(s.pos, k.usi) === m)));
    s.answer(R.moveFromUsi(s.pos, n.usi)); } return s.record(new Date(at)); };
  const r = [1, 2, 3].map((d) => solve(d * 1e6));
  const path = R.leavesOf(tree.root)[0].path;
  check('2回ではまだ覚えていない', R.knownMoves(r.slice(0, 2), B).size, 0);
  const known = R.knownMoves(r, B);
  check('3回続けて正解した手だけ', known.size, path.filter((n, i) => i % 2 === 0).length);
  check('何も覚えていなければ初手から', run({ known: new Set() }).skipped, 0);
  check('覚えた枝は初手から', run({ known, stats: R.aggregate(r) }).skipped, 0);
  { const s = run({ known }); check('全部覚えた手でも最後の問題は聞く', [s.skipped, s.history.length], [path.length - 2, path.length - 2]);
    s.autoMove(); check('相手の手のあと、自分の番', [s.myTurn, s.correctNode().id], [true, path[path.length - 1].id]);
    s.answer(R.moveFromUsi(s.pos, s.correctNode().usi)); const x = s.record();
    check('飛ばした手は記録に入れない', [x.leaf, x.clean, x.moves.length], [path[path.length - 1].id, true, 1]); }
  { const miss = R.knownMoves([...r, solve(9e6, path[2].usi)], B); const s = run({ known: miss });
    check('間違えたら、次はその問題の直前から', s.skipped, 1); }
  { const s = run({ leaf: L[1] }); check('枝を決めて初手から', [s.skipped, s.target.leaf], [0, L[1]]); }
  { const copy = JSON.parse(JSON.stringify(tree)); const s = new R.Session(copy, 'vol2/01', new Map(), one, { known });
    check('ほかの章でも、同じ手順なら飛ばす', s.skipped, path.length - 2); }
}

// 終わったあとの「あと何回」
{ const x = (clean, streak) => R.progressAfter(new Map([['c#n1', { cleanStreak: streak }]]), { chapter: 'c', leaf: 'n1', clean });
  check('はじめてノーミス', R.progressAfter(new Map(), { chapter: 'c', leaf: 'n1', clean: true }), { streak: 1, left: 2, justLearned: false });
  check('3回目で覚えた', x(true, 2), { streak: 3, left: 0, justLearned: true });
  check('覚えたあとのノーミス', x(true, 3), { streak: 4, left: 0, justLearned: false });
  check('間違えたら0から', x(false, 2), { streak: 0, left: 3, justLearned: false }); }

// 続きから
{ const ch = (...n) => n.map((left, i) => ({ key: 'c' + (i + 1), left })); const r = (chapter, at) => ({ chapter, at });
  check('記録がなければ最初の章', R.continueFrom(ch(3, 3), []), { key: 'c1', first: true });
  check('最後に解いた章', R.continueFrom(ch(3, 3, 3), [r('c2', '5'), r('c1', '3')]).key, 'c2');
  check('覚え終わっていたら次の章', R.continueFrom(ch(3, 0, 0, 2), [r('c2', '5')]).key, 'c4');
  check('後ろに残りがなければ前に戻る', R.continueFrom(ch(3, 0, 0), [r('c3', '5')]).key, 'c1');
  check('全部覚えたら最後に解いた章', R.continueFrom(ch(0, 0), [r('c2', '5')]).key, 'c2');
  check('知らない章の記録は無視', R.continueFrom(ch(1, 1), [r('sample/00', '9'), r('c2', '5')]).key, 'c2');
  check('章がなければ出さない', R.continueFrom([], []), null); }

console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
