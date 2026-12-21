import * as S from '../shogi.js';
let ok = 0, ng = 0;
const check = (name, got, want) => {
  if (got === want) { ok++; console.log('OK  ', name, got); }
  else { ng++; console.log('NG  ', name, 'got', got, 'want', want); }
};
const empty = (turn = S.SENTE) => ({ board: new Array(81).fill(null), hands: [{R:0,B:0,G:0,S:0,N:0,L:0,P:0},{R:0,B:0,G:0,S:0,N:0,L:0,P:0}], turn });
const put = (pos, f, r, t, c) => { pos.board[S.idx(f, r)] = { t, c }; };
const kifu = (pos, f1, r1, f2, r2, promote = false) => {
  const lm = S.legalMoves(pos);
  const m = lm.find(m => !m.drop && m.from === S.idx(f1, r1) && m.to === S.idx(f2, r2) && !!m.promote === promote);
  return m ? S.moveToKifu(pos, m, null, lm) : '(指せない)';
};

// 1. 既知の手数（初期局面から）
const p0 = S.initialPosition();
check('perft1', S.perft(p0, 1), 30);
check('perft2', S.perft(p0, 2), 900);
console.time('perft3');
check('perft3', S.perft(p0, 3), 25470);
console.timeEnd('perft3');

// 2. 表記
check('初手', kifu(p0, 7, 7, 7, 6), '▲７六歩');
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,6,9,'G',0); put(p,4,9,'G',0);
  check('金 左', kifu(p,6,9,5,8), '▲５八金左'); check('金 右', kifu(p,4,9,5,8), '▲５八金右'); }
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,5,9,'G',0); put(p,4,9,'G',0);
  check('金 直', kifu(p,5,9,5,8), '▲５八金直'); check('金 右(直の相手)', kifu(p,4,9,5,8), '▲５八金右'); }
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,5,9,'G',0); put(p,5,7,'G',0);
  check('金 上', kifu(p,5,9,5,8), '▲５八金上'); check('金 引', kifu(p,5,7,5,8), '▲５八金引'); }
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,6,8,'G',0); put(p,4,9,'G',0);
  check('金 寄', kifu(p,6,8,5,8), '▲５八金寄'); check('金 上(寄の相手)', kifu(p,4,9,5,8), '▲５八金上'); }
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,6,9,'G',0); put(p,4,9,'G',0); put(p,4,8,'G',0);
  check('金 3枚 右上', kifu(p,4,9,5,8), '▲５八金右上'); check('金 3枚 寄', kifu(p,4,8,5,8), '▲５八金寄'); check('金 3枚 左', kifu(p,6,9,5,8), '▲５八金左'); }
{ const p = empty(1); put(p,5,9,'K',0); put(p,1,1,'K',1); put(p,6,1,'G',1); put(p,4,1,'G',1);
  // 後手から見ると 4一 が左、6一 が右
  check('後手 金 右', kifu(p,6,1,5,2), '△５二金右'); check('後手 金 左', kifu(p,4,1,5,2), '△５二金左'); }
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,4,4,'S',0);
  check('銀 成', kifu(p,4,4,4,3,true), '▲４三銀成'); check('銀 不成', kifu(p,4,4,4,3,false), '▲４三銀不成'); }

// 3. 打つ
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,4,9,'G',0); p.hands[0].G = 1;
  const lm = S.legalMoves(p);
  const d = lm.find(m => m.drop && m.piece === 'G' && m.to === S.idx(5,8));
  check('金打（盤の金も行ける）', S.moveToKifu(p, d, null, lm), '▲５八金打');
  const d2 = lm.find(m => m.drop && m.piece === 'G' && m.to === S.idx(5,5));
  check('金（打は付かない）', S.moveToKifu(p, d2, null, lm), '▲５五金'); }

// 4. 禁じ手
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,5,7,'P',0); p.hands[0].P = 1; p.hands[0].N = 1;
  const lm = S.legalMoves(p);
  check('二歩は打てない', lm.some(m => m.drop && m.piece==='P' && S.fileOf(m.to)===5), false);
  check('一段目に歩は打てない', lm.some(m => m.drop && m.piece==='P' && S.rankOf(m.to)===1), false);
  check('二段目に桂は打てない', lm.some(m => m.drop && m.piece==='N' && S.rankOf(m.to)<=2), false); }
{ const p = empty(); put(p,1,1,'K',1); put(p,9,9,'K',0); put(p,2,3,'G',0); put(p,3,3,'N',0); p.hands[0].P = 1; p.hands[0].G = 1;
  const lm = S.legalMoves(p);
  check('打ち歩詰めは打てない', lm.some(m => m.drop && m.piece==='P' && m.to===S.idx(1,2)), false);
  check('金なら打てる', lm.some(m => m.drop && m.piece==='G' && m.to===S.idx(1,2)), true);
  const after = S.applyMove(p, lm.find(m => m.drop && m.piece==='G' && m.to===S.idx(1,2)));
  check('金打で詰み', S.legalMoves(after).length, 0); }
{ const p = empty(); put(p,5,1,'K',1); put(p,1,9,'K',0); put(p,4,2,'P',0);
  const lm = S.legalMoves(p).filter(m => m.from === S.idx(4,2));
  check('歩は一段目で必ず成る', lm.length === 1 && lm[0].promote, true); }
{ const p = empty(); put(p,5,1,'K',1); put(p,5,9,'K',0); put(p,5,8,'G',0); put(p,5,5,'R',1);
  const lm = S.legalMoves(p);
  check('ピンされた金は横に動けない', lm.some(m => m.from === S.idx(5,8) && m.to === S.idx(4,8)), false); }

// 5. 同
{ let p = S.initialPosition();
  const play = (f1,r1,f2,r2) => { const m = S.legalMoves(p).find(m => m.from===S.idx(f1,r1) && m.to===S.idx(f2,r2) && !m.promote); return m; };
  let prev = null; const out = [];
  for (const [a,b,c,d] of [[7,7,7,6],[3,3,3,4],[8,8,2,2]]) {
    const lm = S.legalMoves(p);
    const m = lm.find(m => m.from===S.idx(a,b) && m.to===S.idx(c,d) && !m.promote);
    out.push(S.moveToKifu(p, m, prev, lm)); p = S.applyMove(p, m); prev = m;
  }
  const lm = S.legalMoves(p); const m = lm.find(m => m.from===S.idx(3,1) && m.to===S.idx(2,2));
  out.push(S.moveToKifu(p, m, prev, lm));
  check('同', out.join(' '), '▲７六歩 △３四歩 ▲２二角不成 △同　銀'); }

console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
