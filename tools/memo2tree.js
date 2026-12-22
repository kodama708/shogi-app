// 使い方: node tools/memo2tree.js <読み取りメモ.txt> <出力.json>
// 出力先にすでに木があれば、同じ手には同じ番号をつけ直す（解答記録が消えないように）。
import fs from 'node:fs';
import { memoToTree, MemoError } from '../memo.js';

const [, , memoPath, outPath] = process.argv;
if (!memoPath || !outPath) {
  console.error('使い方: node tools/memo2tree.js <読み取りメモ.txt> <出力.json>');
  process.exit(2);
}
const old = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : null;
try {
  const { tree, warnings } = memoToTree(fs.readFileSync(memoPath, 'utf8'), old);
  for (const w of warnings) console.log('注意:', w);
  fs.writeFileSync(outPath, JSON.stringify(tree, null, 2) + '\n');
  let count = 0;
  const walk = (ns) => ns.forEach((n) => { count++; walk(n.children); });
  walk(tree.root);
  for (const s of tree.starts || []) walk(s.root);
  console.log(`できた: ${outPath}（${tree.starts ? tree.starts.length + '局面、' : ''}${count}手、次の番号 n${tree.nextId}）`);
} catch (e) {
  if (e instanceof MemoError) { console.error('止まった:', e.message); process.exit(1); }
  throw e;
}
