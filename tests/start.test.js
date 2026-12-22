// 途中の局面から始める章のテスト（局面は自作。本の中身ではない）
import * as S from '../shogi.js';
import { memoToTree, MemoError } from '../memo.js';
import * as R from '../review.js';
let ok = 0, ng = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name); }
  else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
const err = (memo) => { try { memoToTree(memo); return '(エラーにならなかった)'; } catch (e) { if (e instanceof MemoError) return e.message; throw e; } };

const head = '# 9巻 第9章 試し\n四間飛車側: 先手\n';
const init = `|v香v桂v銀v金v玉v金v銀v桂v香|一
| ・v飛 ・ ・ ・ ・ ・v角 ・|二
|v歩v歩v歩v歩v歩v歩 ・v歩v歩|三
| ・ ・ ・ ・ ・ ・v歩 ・ ・|四
| ・ ・ ・ ・ ・ ・ ・ ・ ・|五
| ・ ・ 歩 ・ ・ ・ ・ ・ ・|六
| 歩 歩 ・ 歩 歩 歩 歩 歩 歩|七
| ・ 角 ・ ・ ・ ・ ・ 飛 ・|八
| 香 桂 銀 金 玉 金 銀 桂 香|九
`;
const mate = `| ・ ・ ・ ・v玉 ・ ・ ・ ・|
| ・ ・ ・ ・ ・ ・ ・ ・ ・|
| ・ ・ ・ ・ 歩 ・ ・ ・ ・|
| ・ ・ ・ ・ ・ ・ ・ ・ ・|
| ・ ・ ・ ・ ・ ・ ・ ・ ・|
| ・ ・ ・ ・ ・ ・ ・ ・ ・|
| ・ ・ ・ ・ ・ ・ ・ ・ ・|
| ・ ・ ・ ・ ・ ・ ・ ・ ・|
| ・ ・ ・ ・ 玉 ・ ・ ・ ・|
`;
const pos1 = `局面 問1 p1: △３四歩まで\n後手の持ち駒: なし\n${init}先手の持ち駒: なし\n`;
const pos2 = `局面 問2 p2: △５一玉まで\n後手の持ち駒: 飛二角二金三銀四桂四香四歩十七\n${mate}先手の持ち駒: 金\n`;
const memo = `${head}${pos1}本線 p2: ▲２二角成 △同銀 ▲４五角\n失敗1（本線の1手目から）p2: ▲３三角成 △同桂\n${pos2}本線 p3: ▲５二金\n`;
const { tree, warnings } = memoToTree(memo);

check('局面が2つ', [tree.start, tree.root, tree.starts.map((s) => [s.name, s.page, s.last])],
  ['positions', [], [['問1', 1, '△３四歩'], ['問2', 2, '△５一玉']]]);
check('注意なし（駒の合計が合う）', warnings, []);
{ let p = S.initialPosition();
  for (const t of ['▲７六歩', '△３四歩']) p = S.applyMove(p, S.legalMoves(p).find((m) => S.moveToKifu(p, m) === t));
  check('図から読んだ局面＝初手から進めた局面', tree.starts[0].sfen, S.toSfen(p));
  check('局面の文字を戻すと同じ', S.fromSfen(S.toSfen(p)), p); }
check('同じ「本線」の名前を局面ごとに使える', tree.starts.map((s) => s.root.map((n) => [n.kifu, n.kind])),
  [[['▲２二角成', 'main'], ['▲３三角成', 'mistake']], [['▲５二金', 'main']]]);
check('番号は章の中で重ならない', (() => { const ids = []; const w = (ns) => ns.forEach((n) => { ids.push(n.id); w(n.children); }); tree.starts.forEach((s) => w(s.root)); return new Set(ids).size === ids.length; })(), true);

// 局面を前に足して作り直しても、番号は変わらない
{ const again = memoToTree(`${head}${pos2}本線: ▲５二金\n${pos1}本線: ▲２二角成 △同銀 ▲４五角`, JSON.parse(JSON.stringify(tree))).tree;
  check('並べ替えても番号は同じ', [again.starts[0].root[0].id, again.starts[1].root[0].id], [tree.starts[1].root[0].id, tree.starts[0].root[0].id]); }

// 出題
const leaves = R.chapterLeaves(tree);
check('枝は局面ごとに数える（失敗例は除く）', leaves.map((l) => l.start.name), ['問1', '問2']);
check('章のまとめ', R.chapterSummary(tree, 'x', new Map()).total, 2);
{ const s = new R.Session(tree, 'x', new Map(), () => 0.99);
  check('くじで選んだ局面から始まる', [s.start.name, S.toSfen(s.pos), s.myTurn], ['問2', tree.starts[1].sfen, true]);
  check('正解で終わる', [s.answer(R.moveFromUsi(s.pos, 'G*5b')).result, s.done, s.record().leaf], ['correct', true, tree.starts[1].root[0].id]); }
{ const s = new R.Session(tree, 'x', new Map(), () => 0);
  const r = s.answer(R.moveFromUsi(s.pos, '8h3c+'));
  check('失敗例は咎め方が返る', [r.result, r.refute.map((n) => n.kifu)], ['retry', ['▲３三角成', '△同　桂']]);
  s.answer(R.moveFromUsi(s.pos, '8h2b+'));
  check('相手の手', s.opponentMove().node.kifu, '△同　銀'); }

// 図の最後の手のマスで取る手は「同」と書ける
{ const t = memoToTree(`${head}局面 問3: △２二馬まで\n後手の持ち駒: なし\n${init.replace('v角', 'v馬')}先手の持ち駒: なし\n本線: ▲同角成`).tree;
  check('1手目の「同」', t.starts[0].root[0].usi, '8h2b+'); }

// 「△３四同歩まで」のような図の書き方
{ const t = memoToTree(`${head}局面 問4: △3四同歩まで\n後手の持ち駒: なし\n${init}先手の持ち駒: なし\n本線: ▲６六歩`).tree;
  check('図の「△３四同歩まで」', [t.starts[0].last, t.starts[0].lastTo], ['△３四同歩', S.idx(3, 4)]); }

// 書き写しの間違いに気づく
const one = (b, hand = 'なし', last = '△３四歩') => `${head}局面 問1: ${last}まで\n後手の持ち駒: ${hand}\n${b}先手の持ち駒: なし\n本線: ▲６六歩`;
check('駒の合計が合わなければ注意', memoToTree(one(init, '歩')).warnings.map((w) => w.includes('歩が19枚')), [true]);
check('二歩', err(one(init.replace('| ・ ・ ・ ・ ・ ・v歩 ・ ・|四', '| ・ ・ ・ ・ ・ ・v歩v歩 ・|四'))).includes('２筋が二歩') || err(one(init.replace('| ・ ・ ・ ・ ・ ・v歩 ・ ・|四', '| ・ ・ ・ ・ ・ ・v歩v歩 ・|四'))).includes('2筋が二歩'), true);
check('マスの数', err(one(init.replace('| ・v飛 ・', '| ・v飛'))).includes('9マス'), true);
check('段の数', err(one(init.replace(/\| 香 桂 銀.*\n/, ''))).includes('8段しかない'), true);
check('最後の手のマスに駒がない', err(one(init, 'なし', '△５五角')).includes('指した側の駒がない'), true);
check('持ち駒の行がない', err(`${head}局面 問1: △３四歩まで\n${init}本線: ▲６六歩`).includes('両方の行が要る'), true);
check('本線がない', err(`${head}${pos1}${pos2}本線: ▲５二金`).includes('本線の行がない'), true);
check('初手からの手順とは混ぜられない', err(`${head}本線: ▲７六歩\n${pos1}本線: ▲６六歩`).includes('同じ章に書けない'), true);

console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
