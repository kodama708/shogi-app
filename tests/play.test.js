// 対局の決まりのテスト（手順は自作。本の中身ではない）
import * as S from '../shogi.js';
import * as P from '../play.js';
import { memoToTree, toUsi } from '../memo.js';
globalThis.window = {};
const { parseCandidates } = await import('../engine.js');
let ok = 0, ng = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name); } else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
const cp = (usi, v) => ({ usi, cp: v, mate: null });
const mate = (usi, win, plies) => ({ usi, cp: null, mate: { win, plies } });
const L = (o) => ({ spread: 50, limit: 200, sees: 3, miss: 0.5, ...o });

// 候補手の読み取り
check('全部そろった、いちばん深い読みを使う', parseCandidates([
  'info depth 1 score cp 9 multipv 1 pv 7g7f', 'info depth 1 score cp 5 multipv 2 pv 2g2f',
  'info depth 2 score cp 30 multipv 1 pv 2g2f 3c3d', 'info depth 2 score cp 20 multipv 2 pv 7g7f',
  'info depth 3 score cp 40 lowerbound multipv 1 pv 9g9f', 'info depth 3 score cp 35 multipv 1 pv 5g5f', 'bestmove 5g5f',
]), [cp('2g2f', 30), cp('7g7f', 20)]);
check('候補なし', parseCandidates(['bestmove resign']), []);

// 手の選び方
check('手加減なしは最善', P.chooseMove([cp('a', 50), cp('b', 49)], P.levelOf(6), () => 0.99).usi, 'a');
{ const n = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 1000; i++) n[P.chooseMove([cp('a', 100), cp('b', 60), cp('c', -300)], L(), () => i / 1000).usi]++;
  check('少し劣る手も選ぶ・悪すぎる手は選ばない', [n.a > n.b, n.b > 200, n.c], [true, true, 0]); }
check('短い詰みは見逃さない', P.chooseMove([mate('m', true, 3), cp('a', 900)], L(), () => 0).usi, 'm');
check('長い詰みは見逃すことがある', [0, 0.9].map((r) => P.chooseMove([mate('m', true, 9), cp('a', 900)], L(), () => r).usi), ['a', 'm']);
check('いちばん短い詰みを選ぶ', P.chooseMove([mate('m', true, 9), mate('k', true, 5)], L(), () => 0).usi, 'k');
check('詰まされる手は、ほかがあれば選ばない', [0, 0.999].map((r) => P.chooseMove([cp('a', -900), mate('x', false, 2)], L(), () => r).usi), ['a', 'a']);
check('どれも詰まされるなら、いちばん長い手', P.chooseMove([mate('x', false, 8), mate('y', false, 2)], L()).usi, 'x');
check('候補なし', P.chooseMove([], L()), null);
check('段は6つ', P.LEVELS.map((l) => l.id), [1, 2, 3, 4, 5, 6]);

// 終局
const back = ['2h3h', '8b7b', '3h2h', '7b8b'];
const play = (us) => { const r = P.replay(us); return P.gameEnd(r.history, r.pos); };
check('3回目までは続く', play([...back, ...back]), null);
check('4回目で千日手', play([...back, ...back, ...back]), { winner: null, reason: '千日手' });
{ // 飛車で王手をかけ続ける
  let pos = S.fromSfen('4k4/9/9/9/9/9/9/9/R3K4 b - 1');
  const history = [];
  const go = (u) => { const move = S.legalMoves(pos).find((m) => toUsi(m) === u); history.push({ pos, move }); pos = S.applyMove(pos, move); };
  go('9i9a');
  for (let i = 0; i < 3; i++) { go('5a5b'); go('9a9b'); go('5b5a'); go('9b9a'); }
  check('王手の千日手は、王手をかけた側の負け', P.gameEnd(history, pos), { winner: S.GOTE, reason: '連続王手の千日手' }); }
check('詰み', P.gameEnd([], S.fromSfen('4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1')), { winner: S.SENTE, reason: '詰み' });
check('手数の上限', P.gameEnd(new Array(P.MAX_MOVES).fill({ pos: S.fromSfen('9/9/9/9/9/9/9/9/4K3k b - 1') }), S.initialPosition()).winner, null);

// 本の形
const tree = memoToTree(`# 9巻 第9章 試し
四間飛車側: 先手
本線 p1: ▲７六歩 △３四歩 ▲６六歩 △８四歩 ▲６八飛 △６二銀 ▲４八玉 △４二玉
変化A（本線の4手目から）p1: △５四歩 ▲６八飛
失敗1（本線の5手目から）p1: ▲７八飛 △８五歩
失敗2（本線の6手目から）p1: △７四歩 ▲７八飛
`).tree;
const idx = P.bookIndex(tree);
const at = (us) => P.replay(us);
const open = (us, rng) => { const r = at(us); return P.openingMoves(idx, [], r.pos, r.history, rng); };
check('相手の駒組みの手', idx.plan, ['3c3d', '8c8d', '7a6b', '5a4b']);
check('本の手の候補', open(['7g7f', '3c3d', '6g6f']).map((x) => x.usi).sort(), ['5c5d', '8c8d']);
check('失敗例には本のとがめ方', open(['7g7f', '3c3d', '6g6f', '8c8d', '7h7h', '2h7h'].filter((u) => u !== '7h7h')), [{ usi: '8d8e', kind: 'book' }]);
check('相手の失敗例は指さない', open(['7g7f', '3c3d', '6g6f', '8c8d', '2h6h']), [{ usi: '7a6b', kind: 'book' }]);
check('手順が前後しても本に戻る', open(['6g6f', '3c3d', '7g7f'], () => 0.5).length, 2);
check('本にない局面では駒組みの続き', open(['1g1f']), [{ usi: '3c3d', kind: 'plan' }, { usi: '8c8d', kind: 'plan' }]);
check('ほかの章も見る', (() => { const r = at(['7g7f', '3c3d', '6g6f', '8c8d', '2h6h']); return P.openingMoves({ moves: new Map(), plan: [] }, [idx], r.pos, r.history).map((x) => x.usi); })(), ['7a6b']);
check('選べる章', P.openingChapters({ 'vol9/09': tree, 'vol9/10': { ...tree, starts: [] } }).map((c) => c.key), ['vol9/09']);

const left = (us) => P.leftBook([idx], at(us).history, S.SENTE);
check('本のとおり', left(['7g7f', '3c3d', '6g6f', '8c8d', '2h6h']), null);
check('本の失敗例で外れた', left(['7g7f', '3c3d', '6g6f', '8c8d', '2h7h']), { no: 5, at: 4, usi: '2h7h', bad: true, book: ['2h6h'] });
check('本にない手で外れた', left(['7g7f', '3c3d', '2g2f']), { no: 3, at: 2, usi: '2g2f', bad: false, book: ['6g6f'] });
check('相手が外れたのは数えない', left(['7g7f', '1c1d', '2g2f']), null);

// 振り返り
{ const h = at(['7g7f', '3c3d', '6g6f', '8c8d', '2h6h']).history;
  check('自分の手だけ・大きい順に選んで手順の順に並べる', P.bigDrops(h, [0, 0, 900, 100, 900, -900], S.SENTE).map((d) => [d.no, d.before, d.after]), [[3, 900, 100], [5, 900, -900]]);
  check('後手なら後手の手', P.bigDrops(h, [0, 0, -900, -900, -900, 0], S.GOTE).map((d) => d.no), [2]);
  check('大差の中の差は数えない', P.bigDrops(h, [5000, 4000, 4000, 3000, 3000, 2500], S.SENTE), []); }
check('保存した手順を戻す', at(['7g7f', '3c3d']).history.map((x) => x.text), ['▲７六歩', '△３四歩']);
check('壊れた手順', at(['7g7f', '7g7f']), null);

// 振り返りで、長く調べ直す手
{ const hist = [0, 1, 0, 1, 0, 1].map((turn) => ({ pos: { turn } }));
  check('直後の点数が揺れても、次の点数で拾う', P.suspects(hist, [50, 40, 60, 74, 74, -150, -380], S.SENTE), [4]);
  check('ほとんど動いていなければ拾わない', P.suspects(hist, [50, 40, 60, 30, 45, 20, 50], S.SENTE), []);
  check('大きい順に選んで、手順の順に返す', P.suspects(hist, [0, -900, -900, -1200, -1200, -3000, -3000], S.SENTE, 2), [0, 4]); }
console.log(`${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
