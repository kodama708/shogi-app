import { memoToTree, MemoError } from '../memo.js';
let ok = 0, ng = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name, g.length > 80 ? '' : g); }
  else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
const err = (memo) => { try { memoToTree(memo); return '(エラーにならなかった)'; } catch (e) { if (e instanceof MemoError) return e.message; throw e; } };
// 試し用の短い手順（本の中身ではない）
const memo = `# 1巻 第1章 試し
四間飛車側: 先手
本線 p10: ▲７六歩 △３四歩 ▲６六歩 △８四歩 ▲６八飛 △８五歩 ▲７七角 [第1図 p11] △６二銀 ▲４八玉
変化A（本線の4手目から）p12: △６二銀 ▲６八飛
失敗1（本線の5手目から）p12: ▲５六歩 △８五歩
変化B（変化Aの5手目から）: ▲４八玉`;
const { tree, warnings } = memoToTree(memo);
const line = (nodes) => { const out = []; let n = nodes[0]; while (n) { out.push(n.kifu); n = n.children[0]; } return out.join(' '); };
check('本線', line(tree.root), '▲７六歩 △３四歩 ▲６六歩 △８四歩 ▲６八飛 △８五歩 ▲７七角 △６二銀 ▲４八玉');
const n3 = tree.root[0].children[0].children[0];
check('4手目の分岐', n3.children.map(n => [n.kifu, n.kind]), [['△８四歩','main'],['△６二銀','variation']]);
const n4 = n3.children[0];
check('失敗例', n4.children.map(n => [n.kifu, n.kind]), [['▲６八飛','main'],['▲５六歩','mistake']]);
check('失敗の咎め', n4.children[1].children.map(n => [n.kifu, n.kind]), [['△８五歩','variation']]);
const a4 = n3.children[1];
check('変化Bは変化Aの5手目から', a4.children.map(n=>[n.kifu, n.kind]), [['▲６八飛','variation'],['▲４八玉','variation']]);
let fig = null; (function w(ns){ for (const n of ns){ if (n.fig) fig = [n.kifu, n.fig, n.page]; w(n.children);} })(tree.root);
check('図', fig, ['▲７七角', '第1図', 11]);
check('USI', [tree.root[0].usi, tree.side, tree.volume, tree.chapter], ['7g7f', 'sente', 1, 1]);
check('注意なし', warnings, []);

// 書き方の揺れ
{ const r = memoToTree(`# 1巻 第2章\n四間飛車側: 後手\n本線: ▲7六歩 △3四歩 ▲2二角成 △同銀 ▲6五角`);
  check('半角・同銀', line(r.tree.root), '▲７六歩 △３四歩 ▲２二角成 △同　銀 ▲６五角');
  check('揺れは注意なし', r.warnings, []); }
{ const r = memoToTree(`# 1巻 第2章\n四間飛車側: 後手\n本線: ▲7六歩 △3四歩 ▲2二角成 △2二銀`);
  check('同を座標で書いても受け入れて注意', r.warnings.length, 1); }

{ const r = memoToTree(`# 1巻 第2章\n四間飛車側: 後手\n本線: ▲7六歩 △3四歩 ▲2二角成 △2二同銀`);
  check('「２二同銀」の書き方', [line(r.tree.root), r.warnings], ['▲７六歩 △３四歩 ▲２二角成 △同　銀', []]); }

{ const r = memoToTree(`# 1巻 第5章\n四間飛車側: 先手\n本線: ▲７六歩 △３四歩 ▲６六歩 △６二銀 ▲６八飛 △４二玉 ▲４八玉 △３二玉 ▲３八玉 △５二金右 ▲２八玉 △４二金直`);
  let n = r.tree.root[0]; while (n.children.length) n = n.children[0];
  check('本の「金直」', [n.usi, r.warnings.length], ['4a4b', 0]); }

// 間違いを見つける
check('指せない手', err(`# 1巻 第3章\n四間飛車側: 先手\n本線: ▲７六歩 △３四歩 ▲５七銀`).includes('3手目） ▲５七銀：この局面では指せない'), true);
check('手番違い', err(`# 1巻 第3章\n四間飛車側: 先手\n本線: ▲７六歩 ▲２六歩`).includes('後手(△)の番のはず'), true);
check('もとの手順がない', err(`# 1巻 第3章\n四間飛車側: 先手\n本線: ▲７六歩\n変化A（変化Zの2手目から）: △３四歩`).includes('まだ出てきていない'), true);
check('分岐になっていない', err(`# 1巻 第3章\n四間飛車側: 先手\n本線: ▲７六歩 △３四歩\n変化A（本線の2手目から）: △３四歩`).includes('分岐になっていない'), true);
check('四間飛車側がない', err(`# 1巻 第3章\n本線: ▲７六歩`).includes('四間飛車側'), true);

// 番号が変わらない（メモを直して作り直しても）
{ const memo2 = memo.replace('変化A（本線の4手目から）p12: △６二銀 ▲６八飛', '変化C（本線の2手目から）: △８四歩\n変化A（本線の4手目から）p12: △６二銀 ▲６八飛');
  const r2 = memoToTree(memo2, tree);
  const ids = (t) => { const m = {}; (function w(ns, p){ for (const n of ns){ m[p+'/'+n.usi]=n.id; w(n.children, p+'/'+n.usi);} })(t.root, ''); return m; };
  const a = ids(tree), b = ids(r2.tree);
  check('前からある手の番号は同じ', Object.keys(a).every(k => a[k] === b[k]), true);
  check('新しい手は新しい番号', Object.keys(b).filter(k => !a[k]).map(k => b[k]), ['n' + tree.nextId]); }
// 1手目から手番を間違えたときも分かる
check('変化の手番違い', err(memo.replace('変化Aの5手目から','変化Aの6手目から')).includes('変化B 6手目） ▲４八玉：この手は後手(△)の番のはず'), true);

// 居飛車番の印 {居飛車番}
{ const r = memoToTree(`# 1巻 第4章 試し\n四間飛車側: 先手\n本線: ▲７六歩 △３四歩{居飛車番} ▲６六歩 △８四歩\n失敗1（本線の2手目から）: △８四歩 ▲６六歩`);
  const n2 = r.tree.root[0].children;
  check('居飛車番は quiz', n2.map(n => [n.kifu, n.kind, n.quiz ?? null]), [['△３四歩','main',true],['△８四歩','mistake',null]]);
  check('印のない手に quiz はつかない', r.tree.root[0].quiz ?? null, null);
  check('項目の並び', Object.keys(n2[0]), ['id','usi','kifu','kind','quiz','page','children']); }
check('四間飛車側の手に居飛車番', err(`# 1巻 第4章\n四間飛車側: 先手\n本線: ▲７六歩{居飛車番}`).includes('居飛車側の手にだけ'), true);
check('知らない印', err(`# 1巻 第4章\n四間飛車側: 先手\n本線: ▲７六歩 △３四歩{居飛車}`).includes('分からない印'), true);

{ const t = memoToTree(`# 1巻 第2章\n四間飛車側: 先手\n本線: ▲７六歩{問1} △３四歩{居飛車番}{問2} ▲６六歩`).tree;
  const [x] = t.root, [y] = x.children, [z] = y.children;
  check('問番号の印', [[x.kifu, x.q, x.quiz], [y.kifu, y.q, y.quiz], [z.kifu, z.q]], [['▲７六歩', 1, null], ['△３四歩', 2, true], ['▲６六歩', null]]); }
{ const base = '# 1巻 第2章\n四間飛車側: 先手\n本線: ▲７六歩{問1}\n';
  check('本の狙い', memoToTree(base + '狙い 問1: 角の道を開ける').tree.aims, { 1: '角の道を開ける' });
  check('狙いがない章は今までと同じ', 'aims' in memoToTree(base).tree, false);
  check('ない問題の狙いは止まる', err(base + '狙い 問9: あ').includes('問9'), true);
  check('同じ問題に2つは書けない', err(base + '狙い 問1: あ\n狙い 問1: い').includes('もう一つ'), true); }
console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
process.exit(ng ? 1 : 0);
