import * as S from '../shogi.js';
import { memoToTree, toUsi } from '../memo.js';
import * as R from '../review.js';
import * as W from '../why.js';
globalThis.window = {};
const { parseInfo } = await import('../engine.js');
let ok = 0, ng = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name); } else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
check('点数と読み筋', parseInfo(['info depth 3 score cp 10 pv 7g7f', 'info depth 14 seldepth 17 score cp -51 nodes 1 nps 2 pv 7g7f 3c3d', 'bestmove 7g7f']), { cp: -51, mate: null, depth: 14, pv: ['7g7f', '3c3d'] });
check('詰みの点数', [parseInfo(['info depth 9 score mate -4 nodes 1 pv 5a4b']).mate, parseInfo(['info depth 9 score mate +7 nodes 1 pv 5a4b']).mate], [{ win: false, plies: 4 }, { win: true, plies: 7 }]);
check('答えがないとき', parseInfo(['bestmove resign']), null);

const p0 = S.initialPosition();
const mv = (p, u) => R.moveFromUsi(p, u);
{ let asked = null;
  const r = await W.studyMove(p0, null, mv(p0, '7g7f'), S.SENTE, async (sfen, ms) => { asked = [sfen, ms]; return { cp: 40, mate: null, pv: ['3c3d', '8h2b+', '3a2b'] }; }, 100);
  check('指したあとの局面を調べる', asked, [S.toSfen(S.applyMove(p0, mv(p0, '7g7f'))), 100]);
  check('点数は四間飛車側から見る（相手番の＋40は−40）', r.score, -40);
  check('手順', r.steps.map((x) => x.text), ['▲７六歩', '△３四歩', '▲２二角成', '△同　銀']);
  check('最後の局面', S.toSfen(r.end).split(' ').slice(1, 3), ['b', 'Bb']); }
{ const r = await W.studyMove(p0, null, mv(p0, '7g7f'), S.GOTE, async () => ({ cp: 40, mate: null, pv: ['9z9z'] }), 1);
  check('四間飛車が後手なら逆・変な読み筋は止める', [r.score, r.steps.length], [40, 1]); }
{ const r = await W.studyMove(p0, null, mv(p0, '7g7f'), S.SENTE, async () => ({ cp: null, mate: { win: true, plies: 5 }, pv: [] }), 1);
  check('相手の詰み', [r.score, r.mate, W.scoreText(r), W.sideText(r)], [-30000, { win: false, plies: 5 }, '詰み', '居飛車の勝ち']); }
check('点数の見せ方', [120, -350, 0].map((score) => W.scoreText({ score })), ['＋120', '−350', '0']);
check('言葉', [120, -350, 700, 1500, -3000].map((score) => W.sideText({ score })), ['ほぼ互角', '居飛車が少しよい', '四間飛車がよい', '四間飛車が優勢', '居飛車が勝ちそう']);
check('差の言葉', [[-350, 120, true], [100, 150, true], [300, 0, true], [350, -120, false]].map(([a, b, m]) => W.verdict({ score: a }, { score: b }, m).slice(0, 12)),
  ['本の手のほうがよいです。', 'エンジンでは、ほとんど差', 'エンジンでは、あなたの手', '本の手のほうがよいです。']);

// 間違いの控え
{ const { tree } = memoToTree('# 9巻 第9章 試し\n四間飛車側: 先手\n本線: ▲７六歩{問1} △３四歩 ▲６六歩{問2} △８四歩 ▲６八飛{問3}');
  const s = new R.Session(tree, 'x', new Map(), () => 0);
  const a = (u) => s.answer(mv(s.pos, u));
  a('2g2f'); check('答えが出るまでは控えに入れない', s.misses.length, 0);
  a('7g7f'); s.autoMove(); a('6g6f'); s.autoMove(); a('1g1f'); a('9g9f'); s.playCorrect();
  check('控え', s.misses.map((m) => [m.q, m.no, m.wrong.map(toUsi), toUsi(m.book), m.mine]), [[1, 1, ['2g2f'], '7g7f', true], [3, 5, ['1g1f', '9g9f'], '2h6h', true]]); }
{ const { tree } = memoToTree('# 9巻 第9章 試し\n四間飛車側: 先手\n本線: ▲７六歩');
  const s = new R.Session(tree, 'x', new Map(), () => 0);
  s.answer(mv(s.pos, '2g2f')); s.answer(mv(s.pos, '2g2f')); s.playCorrect();
  check('同じ間違いは1つにまとめる', s.misses[0].wrong.length, 1); }
console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
