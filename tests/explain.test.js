// 振り返りの説明文のテスト（局面は自作。本の中身ではない）
import * as S from '../shogi.js';
import { lineOf, balance, balanceText, explain } from '../explain.js';
let ok = 0, ng = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name); } else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
const p0 = S.initialPosition();
const text = (l, me = S.SENTE) => balanceText(balance(l, me));

// 手順
{ const l = lineOf(p0, null, ['7g7f', '3c3d', '8h2b+', '3a2b', 'B*4e']);
  check('手順の名前', l.steps.map((x) => x.text), ['▲７六歩', '△３四歩', '▲２二角成', '△同　銀', '▲４五角']);
  check('最後が駒を取る手でなければ、全部数える', l.sure, 5);
  check('角どうしの交換は、損得なし', text(l), null); }
{ const l = lineOf(p0, null, ['7g7f', '3c3d', '8h2b+']);
  check('取った所で切れた手順は、その前まで数える', [l.steps.length, l.sure, text(l)], [3, 2, null]); }
check('指せない手が来たら、そこで止める', lineOf(p0, null, ['7g7f', '9z9z', '2g2f']).steps.length, 1);

// 損得
{ const l = lineOf(p0, null, ['7g7f', '3c3d', '8h2b+', '8b7b', '2b1a', '7b8b']);
  check('先手から：角と香車を得して、馬を作る', text(l), '角と香車を得し、馬を作れます');
  check('後手から見ると逆', text(l, S.GOTE), '角と香車を損し、馬を作られます'); }
{ const pos = S.fromSfen('4k4/9/9/4s4/9/9/9/4R4/4K4 b - 1');
  const l = lineOf(pos, null, ['5h5d', '5a4b', '5d5a', '4b5a']);
  check('渡してもらう', [text(lineOf(pos, null, ['5h5d', '5a4b', '5d5a', '4b5a', '5i5h'])), l.sure], ['飛車を渡して銀をもらいます', 3]); }

// 場面の説明
const scene = (sfen, mine, good, after, before, prev = null) => {
  const pos = S.fromSfen(sfen);
  return explain({ me: pos.turn, prev, mine: lineOf(pos, prev, mine), good: lineOf(pos, prev, good), after, before });
};
{ const e = scene('4k4/9/9/4s4/9/9/9/4R4/4K4 b - 1', ['5i6h', '5a4b'], ['5h5d', '5a4b', '5i6h'], 0, 900);
  check('取れる駒', e, { title: '５四の銀を取れるところでした', mine: '▲６八玉だと△４二玉。駒の損得はまだありません。', good: '▲５四飛なら、銀を得します。', both: false }); }
check('取っても取り返されるとき', scene('4k4/9/9/3s5/3P5/2S5P/9/7K1/2r6 b - 1', ['2h3h', '5a4b'], ['6e6d', '7i7f', '2h3h', '7f1f', '3h2h'], -500, 0).good, '▲６四歩なら、差し引きで歩を損します。');
check('ふつうの交換', scene('4k4/9/9/4s4/9/9/9/4R4/4K4 b - 1', ['5i6h', '5a4b'], ['5h5d', '5a4b', '5d5a', '4b5a', '5i5h'], 0, 100).good, '▲５四飛なら、飛車を渡して銀をもらいます。');
check('取り返す', scene('4k4/9/9/4s4/9/9/9/4R4/4K4 b - 1', ['5i6h', '5d4c'], ['5h5d'], 0, 900, { to: S.idx(5, 4) }).title, '銀を取り返すところでした');
{ const e = scene('4k4/9/9/9/4l4/9/9/4R4/3K5 b - 1', ['6i7h', '5e5h+', '7h8h'], ['5h5e', '5a4b', '6i7h'], -900, 700);
  check('損する手', [e.title, e.mine], ['５五の香車を取れるところでした', '▲７八玉だと△５八香成で、飛車を損します。']); }
check('損だけのときの見出し', scene('4k4/9/9/9/4l4/4p4/9/4R4/3K5 b - 1', ['6i7h', '5f5g+', '7h8h', '5g5h', '8h9h'], ['5h2h', '5a4b', '6i7h'], -900, 0).title, '飛車を損する手でした');
{ const e = scene('4k4/9/4G4/9/9/9/9/9/4K4 b G 1', ['5i6h', '5a4b'], ['G*5b'], 500, 30000);
  check('詰みの見逃し', [e.title, e.good], ['相手の玉に詰みがありました', '▲５二金打なら、相手の玉が詰みます。']); }
check('詰まされる手', scene('4k4/9/9/9/9/9/9/9/4K4 b - 1', ['5i6h', '5a4b'], ['5i4h', '5a4b'], -30000, 0).title, '自分の玉が詰まされる手でした');
{ const e = scene('4k4/9/9/9/9/9/9/9/4K4 b - 1', ['5i6h', '5a4b'], ['5i4h', '5a4b'], -300, 0);
  check('損得が同じとき', [e.title, e.both], ['▲４八玉と指すところでした', 'どちらも駒の損得はまだなく、そのあとの形に差が出ます。続きを見比べてください。']); }
console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
